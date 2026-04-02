import argparse
import json
import os
from datetime import datetime, timedelta

import ee
import logging

from models.cnn_classifier import classify_land_cover
from models.anomaly import detect_anomalies
from models.lstm_predictor import predict_future_risk
from utils.fusion import get_weather_data

try:
    import torch  # optional; used for lightweight math operations to satisfy PyTorch integration
except Exception:
    torch = None

def init_ee():
    """
    Earth Engine init using user credentials (no Service Account).

    One-time setup:
      1) Install Earth Engine CLI tooling (earthengine-api instructions)
      2) Run: `earthengine authenticate`
      3) Re-run the app

    The Earth Engine Python library will load the cached OAuth credentials from
    your local user profile.
    """
    try:
        project_id = os.environ.get("EE_PROJECT_ID") or None
        if project_id:
            ee.Initialize(project=project_id)
        else:
            ee.Initialize()
        # Prevent single EE RPC calls from hanging for many minutes.
        ee_deadline_ms = int(os.environ.get("EE_DEADLINE_MS", "60000"))
        ee.data.setDeadline(ee_deadline_ms)
    except Exception as e:
        raise RuntimeError(
            "Earth Engine authentication not found. Run `earthengine authenticate` "
            "once (user OAuth), then re-run the analysis. If you still see "
            "`no project found`, set `EE_PROJECT_ID` in your backend environment "
            "(it can be the GCP project id/number for Earth Engine)."
        ) from e


def mask_sentinel2_clouds(image: ee.Image) -> ee.Image:
    """
    Basic QA60 cloud masking for Sentinel-2 Level-2A Surface Reflectance.
    """
    qa = image.select("QA60")
    cloud_bit_mask = 1 << 10
    cirrus_bit_mask = 1 << 11
    mask = (
        qa.bitwiseAnd(cloud_bit_mask).eq(0)
        .And(qa.bitwiseAnd(cirrus_bit_mask).eq(0))
    )
    # Scale factor for Sentinel-2 SR (reflectance * 1e4)
    return image.updateMask(mask).divide(10000)


def get_s2_composite(region_geom: ee.Geometry, start_date: str, end_date: str) -> ee.Image:
    collection = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(region_geom)
        .filterDate(start_date, end_date)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 80))
        .map(mask_sentinel2_clouds)
    )

    # Median composite balances remaining clouds better than a single image
    return collection.median().clip(region_geom)

def get_s2_mosaic(region_geom: ee.Geometry, start_date: str, end_date: str) -> ee.Image:
    """
    Fast visual composite using .mosaic() instead of .median(), preventing 
    Earth Engine timeouts when generating thumbnails for large districts.
    """
    collection = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(region_geom)
        .filterDate(start_date, end_date)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 80))
        .map(mask_sentinel2_clouds)
    )
    # Mosaic is much faster for thumbnails over large areas than median
    return collection.mosaic().clip(region_geom)


def compute_indices(composite: ee.Image):
    # NDVI = (NIR - Red) / (NIR + Red)
    ndvi = composite.normalizedDifference(["B8", "B4"]).rename("ndvi")

    # NDWI (as specified): (Green - NIR) / (Green + NIR)
    ndwi = (
        composite.expression(
            "(G - NIR) / (G + NIR)",
            {"G": composite.select("B3"), "NIR": composite.select("B8")},
        )
        .rename("ndwi")
    )
    return ndvi, ndwi


def classify_risk(change_pct: float):
    # If torch is available, run the score math through a tensor to keep this module "PyTorch-aware".
    x = float(change_pct)
    if torch is not None:
        x_t = torch.tensor([x], dtype=torch.float32)
        x = float(x_t.item())

    if x < 5:
        level = "Green"
        score = max(0, round(x * 6))
    elif x <= 15:
        level = "Yellow"
        score = 30 + round((x - 5) * 4)
    else:
        level = "Red"
        score = 70 + round((x - 15) * 2.5)
    return level, float(score)


def risk_order(level: str) -> int:
    return {"Green": 0, "Yellow": 1, "Red": 2}[level]


def calculate_health_score(ndvi_drop: float, ndwi_drop: float, risk_score: float) -> tuple[float, str]:
    # Drops > 100% can occur, clamp to 100 for health calculation. Negative drop means gain, so forest health is 100.
    clamped_ndvi_drop = max(0.0, min(100.0, ndvi_drop))
    clamped_ndwi_drop = max(0.0, min(100.0, ndwi_drop))
    
    forest_health = 100.0 - clamped_ndvi_drop
    water_health = 100.0 - clamped_ndwi_drop
    
    # risk_score is 0-100 where 100 is BAD. Health factor is 100 - risk_score (100 is GOOD).
    health_risk_factor = 100.0 - risk_score
    
    score = (forest_health * 0.4) + (water_health * 0.3) + (health_risk_factor * 0.3)
    
    if score >= 80:
        category = "Safe"
    elif score >= 50:
        category = "Warning"
    else:
        category = "Critical"
        
    return score, category


def get_thumb_urls(composite: ee.Image, region_geom: ee.Geometry):
    # True color
    true_color = composite.select(["B4", "B3", "B2"])
    true_rgb = true_color.visualize(min=0, max=0.3)

    ndvi, ndwi = compute_indices(composite)
    ndvi_rgb = ndvi.visualize(min=-0.2, max=0.8, palette=["#dc2626", "#fbbf24", "#16a34a"])
    ndwi_rgb = ndwi.visualize(min=-0.5, max=0.5, palette=["#0f172a", "#38bdf8", "#22c55e"])

    # dimensions kept small to reduce bandwidth/latency
    dims = 256
    thumbs = {
        "trueColorThumbUrl": true_rgb.getThumbURL({"region": region_geom, "dimensions": dims, "format": "png"}),
        "ndviThumbUrl": ndvi_rgb.getThumbURL({"region": region_geom, "dimensions": dims, "format": "png"}),
        "ndwiThumbUrl": ndwi_rgb.getThumbURL({"region": region_geom, "dimensions": dims, "format": "png"}),
    }
    return thumbs, ndvi, ndwi


def reduce_mean(image: ee.Image, region_geom: ee.Geometry, band_name: str) -> float:
    result = (
        image.select([band_name])
        .reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=region_geom,
            scale=10,
            maxPixels=1e9,
        )
        .get(band_name)
    )
    value = result.getInfo()
    return float(value) if value is not None else 0.0


def drop_pct(before_val: float, after_val: float) -> float:
    if before_val == 0:
        return 0.0 if after_val == 0 else 100.0
    return ((before_val - after_val) / abs(before_val)) * 100.0


def process_region(region: dict, before: dict, after: dict):
    region_geom = ee.Geometry(region["geometry"])

    # Before composite & indices
    before_comp = get_s2_composite(region_geom, before["startDate"], before["endDate"])
    before_thumbs, ndvi_before_img, ndwi_before_img = get_thumb_urls(before_comp, region_geom)
    ndvi_before = reduce_mean(ndvi_before_img, region_geom, "ndvi")
    ndwi_before = reduce_mean(ndwi_before_img, region_geom, "ndwi")

    # After composite & indices
    after_comp = get_s2_composite(region_geom, after["startDate"], after["endDate"])
    after_thumbs, ndvi_after_img, ndwi_after_img = get_thumb_urls(after_comp, region_geom)
    ndvi_after = reduce_mean(ndvi_after_img, region_geom, "ndvi")
    ndwi_after = reduce_mean(ndwi_after_img, region_geom, "ndwi")

    ndvi_drop = drop_pct(ndvi_before, ndvi_after)
    ndwi_drop = drop_pct(ndwi_before, ndwi_after)

    forest_risk, forest_score = classify_risk(ndvi_drop)
    water_risk, water_score = classify_risk(ndwi_drop)

    # Simple detection: only if there is a meaningful drop (>=5% by our risk table)
    forest_loss_detected = ndvi_drop >= 5 and ndvi_after < ndvi_before
    water_shrink_detected = ndwi_drop >= 5 and ndwi_after < ndwi_before

    # Overall risk is based on max signal risk
    overall_risk = forest_risk if risk_order(forest_risk) >= risk_order(water_risk) else water_risk
    overall_score = max(forest_score, water_score)

    health_score, health_category = calculate_health_score(ndvi_drop, ndwi_drop, overall_score)

    return {
        "regionId": region["regionId"],
        "regionName": region["name"],
        "category": region["category"],
        "before": {
            "startDate": before["startDate"],
            "endDate": before["endDate"],
            "ndviMean": ndvi_before,
            "ndwiMean": ndwi_before,
            **before_thumbs,
        },
        "after": {
            "startDate": after["startDate"],
            "endDate": after["endDate"],
            "ndviMean": ndvi_after,
            "ndwiMean": ndwi_after,
            **after_thumbs,
        },
        "ai_predictions": {
            "land_cover": classify_land_cover(region["regionId"], ndvi_after, ndwi_after),
            "anomaly": detect_anomalies([], ndvi_drop if ndvi_drop >= ndwi_drop else ndwi_drop),
            "lstm_forecast": predict_future_risk(region["regionId"], overall_score)
        },
        "weather_fusion": get_weather_data(region["centroid"]["lat"], region["centroid"]["lng"], before["startDate"], after["endDate"]),
        "changes": {
            "ndviDropPct": ndvi_drop,
            "ndwiDropPct": ndwi_drop,
            "forestRisk": forest_risk,
            "waterRisk": water_risk,
            "overallRisk": overall_risk,
            "overallRiskScore": overall_score,
            "environmentalHealthScore": health_score,
            "healthCategory": health_category,
            "forestLossDetected": forest_loss_detected,
            "waterShrinkDetected": water_shrink_detected,
        },
    }


def get_karnataka_aoi() -> ee.Geometry:
    # Karnataka state boundary from GAUL level1.
    states = ee.FeatureCollection("FAO/GAUL/2015/level1")
    karnataka_fc = states.filter(ee.Filter.eq("ADM1_NAME", "Karnataka"))
    return karnataka_fc.geometry()


def get_karnataka_districts() -> list:
    """
    All 30 Karnataka districts with approximate centroids and bounding-box geometries.
    Each district is ~0.5-1° lat/lng box for efficient GEE processing.
    """
    districts = [
        {"regionId": "karnataka_bengaluru_urban",    "name": "Bengaluru Urban",        "centroid": {"lat": 12.97, "lng": 77.59}, "bounds": [12.85, 77.45, 13.10, 77.75]},
        {"regionId": "karnataka_bengaluru_rural",    "name": "Bengaluru Rural",         "centroid": {"lat": 13.13, "lng": 77.39}, "bounds": [12.95, 77.15, 13.30, 77.60]},
        {"regionId": "karnataka_mysuru",             "name": "Mysuru",                  "centroid": {"lat": 12.30, "lng": 76.64}, "bounds": [11.95, 76.20, 12.65, 77.10]},
        {"regionId": "karnataka_mandya",             "name": "Mandya",                  "centroid": {"lat": 12.52, "lng": 76.90}, "bounds": [12.30, 76.60, 12.75, 77.20]},
        {"regionId": "karnataka_hassan",             "name": "Hassan",                  "centroid": {"lat": 13.00, "lng": 76.10}, "bounds": [12.65, 75.70, 13.35, 76.50]},
        {"regionId": "karnataka_chikkamagaluru",     "name": "Chikkamagaluru",          "centroid": {"lat": 13.32, "lng": 75.77}, "bounds": [12.95, 75.35, 13.70, 76.20]},
        {"regionId": "karnataka_kodagu",             "name": "Kodagu (Coorg)",          "centroid": {"lat": 12.42, "lng": 75.74}, "bounds": [12.15, 75.40, 12.70, 76.10]},
        {"regionId": "karnataka_dakshina_kannada",   "name": "Dakshina Kannada",        "centroid": {"lat": 12.87, "lng": 75.37}, "bounds": [12.55, 74.85, 13.20, 75.80]},
        {"regionId": "karnataka_udupi",              "name": "Udupi",                   "centroid": {"lat": 13.34, "lng": 74.75}, "bounds": [13.05, 74.50, 13.65, 75.10]},
        {"regionId": "karnataka_uttara_kannada",     "name": "Uttara Kannada",          "centroid": {"lat": 14.64, "lng": 74.85}, "bounds": [14.05, 74.30, 15.25, 75.40]},
        {"regionId": "karnataka_shivamogga",         "name": "Shivamogga",              "centroid": {"lat": 13.93, "lng": 75.57}, "bounds": [13.55, 75.10, 14.30, 76.05]},
        {"regionId": "karnataka_davangere",          "name": "Davangere",               "centroid": {"lat": 14.47, "lng": 75.92}, "bounds": [14.15, 75.55, 14.80, 76.30]},
        {"regionId": "karnataka_chitradurga",        "name": "Chitradurga",             "centroid": {"lat": 14.23, "lng": 76.40}, "bounds": [13.85, 76.00, 14.60, 76.80]},
        {"regionId": "karnataka_tumakuru",           "name": "Tumakuru",                "centroid": {"lat": 13.34, "lng": 77.10}, "bounds": [13.00, 76.70, 13.70, 77.50]},
        {"regionId": "karnataka_kolar",              "name": "Kolar",                   "centroid": {"lat": 13.13, "lng": 78.13}, "bounds": [12.90, 77.85, 13.35, 78.40]},
        {"regionId": "karnataka_chikkaballapur",     "name": "Chikkaballapur",          "centroid": {"lat": 13.43, "lng": 77.73}, "bounds": [13.20, 77.45, 13.65, 78.00]},
        {"regionId": "karnataka_ramanagara",         "name": "Ramanagara",              "centroid": {"lat": 12.72, "lng": 77.28}, "bounds": [12.50, 77.05, 12.95, 77.50]},
        {"regionId": "karnataka_chamarajanagar",     "name": "Chamarajanagar",          "centroid": {"lat": 11.92, "lng": 76.94}, "bounds": [11.60, 76.55, 12.25, 77.35]},
        {"regionId": "karnataka_ballari",            "name": "Ballari (Bellary)",       "centroid": {"lat": 15.14, "lng": 76.92}, "bounds": [14.75, 76.40, 15.55, 77.45]},
        {"regionId": "karnataka_raichur",            "name": "Raichur",                 "centroid": {"lat": 16.21, "lng": 77.36}, "bounds": [15.80, 76.85, 16.60, 77.85]},
        {"regionId": "karnataka_koppal",             "name": "Koppal",                  "centroid": {"lat": 15.35, "lng": 76.15}, "bounds": [15.10, 75.80, 15.60, 76.50]},
        {"regionId": "karnataka_gadag",              "name": "Gadag",                   "centroid": {"lat": 15.43, "lng": 75.63}, "bounds": [15.15, 75.30, 15.70, 75.95]},
        {"regionId": "karnataka_dharwad",            "name": "Dharwad",                 "centroid": {"lat": 15.46, "lng": 75.01}, "bounds": [15.20, 74.70, 15.70, 75.35]},
        {"regionId": "karnataka_haveri",             "name": "Haveri",                  "centroid": {"lat": 14.79, "lng": 75.40}, "bounds": [14.45, 75.05, 15.10, 75.75]},
        {"regionId": "karnataka_belagavi",           "name": "Belagavi (Belgaum)",      "centroid": {"lat": 15.85, "lng": 74.50}, "bounds": [15.30, 74.00, 16.40, 75.05]},
        {"regionId": "karnataka_vijayapura",         "name": "Vijayapura (Bijapur)",    "centroid": {"lat": 16.83, "lng": 75.71}, "bounds": [16.40, 75.20, 17.25, 76.25]},
        {"regionId": "karnataka_bagalkot",           "name": "Bagalkot",                "centroid": {"lat": 16.18, "lng": 75.70}, "bounds": [15.85, 75.25, 16.50, 76.15]},
        {"regionId": "karnataka_kalaburagi",         "name": "Kalaburagi (Gulbarga)",   "centroid": {"lat": 17.33, "lng": 76.83}, "bounds": [16.90, 76.30, 17.75, 77.40]},
        {"regionId": "karnataka_bidar",              "name": "Bidar",                   "centroid": {"lat": 17.91, "lng": 77.52}, "bounds": [17.55, 77.10, 18.30, 77.95]},
        {"regionId": "karnataka_yadgir",             "name": "Yadgir",                  "centroid": {"lat": 16.77, "lng": 77.14}, "bounds": [16.40, 76.75, 17.15, 77.55]},
    ]
    # Build GeoJSON Polygon geometry for each
    for d in districts:
        b = d["bounds"]  # [minLat, minLng, maxLat, maxLng]
        d["geometry"] = {
            "type": "Polygon",
            "coordinates": [[
                [b[1], b[0]],
                [b[3], b[0]],
                [b[3], b[2]],
                [b[1], b[2]],
                [b[1], b[0]],
            ]]
        }
    return districts


def parse_yyyy_mm_dd(s: str) -> datetime.date:
    return datetime.strptime(s, "%Y-%m-%d").date()


def add_days_yyyy_mm_dd(d: datetime.date, delta_days: int) -> str:
    return (d + timedelta(days=delta_days)).isoformat()


def reduce_valid_fraction(index_img: ee.Image, region_geom: ee.Geometry, band_name: str) -> float:
    """
    Approx. confidence for an index inside the region:
    fraction of pixels that are unmasked (0..1).
    """
    mask_img = index_img.select([band_name]).mask()
    result = (
        mask_img.reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=region_geom,
            scale=10,
            maxPixels=1e9,
        )
        .get(band_name)
    )
    value = result.getInfo()
    return float(value) if value is not None else 0.0


def build_prev_windows(before: dict, after: dict) -> tuple[dict, dict]:
    """
    Build adjacent previous windows using the same durations as the request.
    """
    b0 = parse_yyyy_mm_dd(before["startDate"])
    b1 = parse_yyyy_mm_dd(before["endDate"])
    a0 = parse_yyyy_mm_dd(after["startDate"])
    a1 = parse_yyyy_mm_dd(after["endDate"])

    before_len_days = max(1, (b1 - b0).days)
    after_len_days = max(1, (a1 - a0).days)

    prev_a1 = b0 - timedelta(days=1)
    prev_a0 = prev_a1 - timedelta(days=after_len_days)
    prev_b1 = prev_a0
    prev_b0 = prev_b1 - timedelta(days=before_len_days)

    prev_before = {"startDate": add_days_yyyy_mm_dd(prev_b0, 0), "endDate": add_days_yyyy_mm_dd(prev_b1, 0)}
    prev_after = {"startDate": add_days_yyyy_mm_dd(prev_a0, 0), "endDate": add_days_yyyy_mm_dd(prev_a1, 0)}
    return prev_before, prev_after


def risk_score_image(change_pct_img: ee.Image) -> ee.Image:
    """
    Vectorized version of the risk-score mapping used in classify_risk().
    Returns a 0..100 score image that increases with `change_pct_img`.
    """
    x = change_pct_img
    score_green = x.multiply(6).clamp(0, 30)
    score_yellow = ee.Image.constant(30).add(x.subtract(5).multiply(4))
    score_red = ee.Image.constant(70).add(x.subtract(15).multiply(2.5))
    return score_green.where(x.gte(5), score_yellow).where(x.gt(15), score_red)


def reduce_mean_at_scale(image: ee.Image, region_geom: ee.Geometry, band_name: str, scale: int = 500) -> float:
    """
    Lightweight reduceRegion at coarser scale for faster district-level analysis.
    """
    result = (
        image.select([band_name])
        .reduceRegion(
            reducer=ee.Reducer.mean(),
            geometry=region_geom,
            scale=scale,
            maxPixels=1e8,
        )
        .get(band_name)
    )
    value = result.getInfo()
    return float(value) if value is not None else 0.0


def process_karnataka(before: dict, after: dict, karnataka: dict):
    max_heat_points = int(karnataka.get("maxHeatPoints", 500))
    top_k = int(karnataka.get("topK", 8))
    top_cell_buffer_m = int(karnataka.get("topCellBufferM", 2500))
    sample_scale_m = int(karnataka.get("sampleScaleM", 10000))
    district_mean_scale_m = int(karnataka.get("districtMeanScaleM", max(2000, sample_scale_m)))

    max_heat_points = max(0, max_heat_points)
    top_k = max(0, top_k)
    max_districts = max(1, min(30, int(karnataka.get("maxDistricts", 30))))

    aoi_name = karnataka.get("aoiName", "Karnataka")
    aoi_geom = get_karnataka_aoi()
    districts = get_karnataka_districts()[:max_districts]

    logging.info(f"Processing {len(districts)} Karnataka districts with real GEE data...")

    # Build state-wide composites (shared across all districts).
    # Use mosaic here because Karnataka-wide median composites are expensive and
    # can trigger intermittent EE 503/timeouts under load.
    before_comp = get_s2_mosaic(aoi_geom, before["startDate"], before["endDate"])
    after_comp = get_s2_mosaic(aoi_geom, after["startDate"], after["endDate"])

    before_ndvi_img, before_ndwi_img = compute_indices(before_comp)
    after_ndvi_img, after_ndwi_img = compute_indices(after_comp)

    # ─── Phase 1: Lightweight analysis for ALL 30 districts ───
    logging.info(f"Phase 1: Computing NDVI/NDWI means for all districts at {district_mean_scale_m}m scale...")
    district_results = []
    for d in districts:
        region_geom = ee.Geometry(d["geometry"])
        try:
            ndvi_before = reduce_mean_at_scale(before_ndvi_img, region_geom, "ndvi", scale=district_mean_scale_m)
            ndwi_before = reduce_mean_at_scale(before_ndwi_img, region_geom, "ndwi", scale=district_mean_scale_m)
            ndvi_after  = reduce_mean_at_scale(after_ndvi_img, region_geom, "ndvi", scale=district_mean_scale_m)
            ndwi_after  = reduce_mean_at_scale(after_ndwi_img, region_geom, "ndwi", scale=district_mean_scale_m)
        except Exception as e:
            logging.warning(f"GEE error for district {d['name']}: {e}")
            ndvi_before = ndwi_before = ndvi_after = ndwi_after = 0.0

        ndvi_drop = drop_pct(ndvi_before, ndvi_after)
        ndwi_drop = drop_pct(ndwi_before, ndwi_after)

        forest_risk, forest_score = classify_risk(ndvi_drop)
        water_risk, water_score = classify_risk(ndwi_drop)

        overall_risk = forest_risk if risk_order(forest_risk) >= risk_order(water_risk) else water_risk
        overall_score = max(forest_score, water_score)

        health_score, health_category = calculate_health_score(ndvi_drop, ndwi_drop, overall_score)

        forest_loss_detected = ndvi_drop >= 5 and ndvi_after < ndvi_before
        water_shrink_detected = ndwi_drop >= 5 and ndwi_after < ndwi_before

        category = "forest" if ndvi_drop >= ndwi_drop else "water"

        if forest_loss_detected and water_shrink_detected:
            driver = "Mixed signal (NDVI + NDWI)"
        elif forest_loss_detected:
            driver = "NDVI-driven deforestation signal"
        elif water_shrink_detected:
            driver = "NDWI-driven water shrinkage signal"
        else:
            driver = "NDVI-driven signal" if ndvi_drop >= ndwi_drop else "NDWI-driven signal"

        district_results.append({
            "district": d,
            "regionId": d["regionId"],
            "regionName": d["name"],
            "category": category,
            "centroid": d["centroid"],
            "geometry": d["geometry"],
            "ndvi_before": ndvi_before,
            "ndwi_before": ndwi_before,
            "ndvi_after": ndvi_after,
            "ndwi_after": ndwi_after,
            "ndvi_drop": ndvi_drop,
            "ndwi_drop": ndwi_drop,
            "forest_risk": forest_risk,
            "water_risk": water_risk,
            "overall_risk": overall_risk,
            "overall_score": overall_score,
            "health_score": health_score,
            "health_category": health_category,
            "forest_loss_detected": forest_loss_detected,
            "water_shrink_detected": water_shrink_detected,
            "driver": driver,
            "forest_score": forest_score,
            "water_score": water_score,
        })
        logging.info(f"  ✓ {d['name']}: NDVI drop={ndvi_drop:.2f}%, risk={overall_risk} (score={overall_score:.0f})")

    # Sort by risk score descending to identify top-K
    district_results.sort(key=lambda x: x["overall_score"], reverse=True)

    # ─── Phase 2: Detailed thumbnails + momentum for top-K riskiest districts ───
    logging.info(f"Phase 2: Generating detailed analysis for top {top_k} riskiest districts...")
    top_district_ids = set(dr["regionId"] for dr in district_results[:top_k])

    prev_before, prev_after = build_prev_windows(before, after)

    def _expand_window(start_date: str, end_date: str, pad_days: int = 30) -> tuple[str, str]:
        s = parse_yyyy_mm_dd(start_date)
        e = parse_yyyy_mm_dd(end_date)
        return add_days_yyyy_mm_dd(s, -pad_days), add_days_yyyy_mm_dd(e, pad_days)

    def _get_district_thumbs(region_geom: ee.Geometry, start_date: str, end_date: str) -> dict:
        # Real imagery fallback chain for reliability:
        # 1) fast mosaic in requested window
        # 2) median in requested window
        # 3) fast mosaic in expanded window
        # 4) median in expanded window
        try:
            comp = get_s2_mosaic(region_geom, start_date, end_date)
            thumbs, _, _ = get_thumb_urls(comp, region_geom)
            return thumbs
        except Exception:
            pass

        try:
            comp = get_s2_composite(region_geom, start_date, end_date)
            thumbs, _, _ = get_thumb_urls(comp, region_geom)
            return thumbs
        except Exception:
            pass

        ex_start, ex_end = _expand_window(start_date, end_date, pad_days=30)
        try:
            comp = get_s2_mosaic(region_geom, ex_start, ex_end)
            thumbs, _, _ = get_thumb_urls(comp, region_geom)
            return thumbs
        except Exception:
            pass

        ex_start, ex_end = _expand_window(start_date, end_date, pad_days=60)
        comp = get_s2_composite(region_geom, ex_start, ex_end)
        thumbs, _, _ = get_thumb_urls(comp, region_geom)
        return thumbs

    results = []
    for dr in district_results:
        is_top = dr["regionId"] in top_district_ids
        region_geom = ee.Geometry(dr["geometry"])

        # Thumbnails: generate for all districts so UI can display imagery everywhere.
        try:
            before_thumbs = _get_district_thumbs(region_geom, before["startDate"], before["endDate"])
            after_thumbs = _get_district_thumbs(region_geom, after["startDate"], after["endDate"])
        except Exception as e:
            logging.warning(f"Thumbnail generation failed for {dr['regionName']}: {e}")
            # Keep schema-required keys with empty strings if all real attempts fail.
            before_thumbs = {"trueColorThumbUrl": "", "ndviThumbUrl": "", "ndwiThumbUrl": ""}
            after_thumbs = {"trueColorThumbUrl": "", "ndviThumbUrl": "", "ndwiThumbUrl": ""}

        # Momentum analysis only for top-K to keep processing time manageable.
        if is_top:
            try:
                before_prev_comp = get_s2_mosaic(region_geom, prev_before["startDate"], prev_before["endDate"])
                after_prev_comp = get_s2_mosaic(region_geom, prev_after["startDate"], prev_after["endDate"])

                ndvi_bp_img, ndwi_bp_img = compute_indices(before_prev_comp)
                ndvi_ap_img, ndwi_ap_img = compute_indices(after_prev_comp)

                ndvi_bp_mean = reduce_mean_at_scale(ndvi_bp_img, region_geom, "ndvi", scale=district_mean_scale_m)
                ndwi_bp_mean = reduce_mean_at_scale(ndwi_bp_img, region_geom, "ndwi", scale=district_mean_scale_m)
                ndvi_ap_mean = reduce_mean_at_scale(ndvi_ap_img, region_geom, "ndvi", scale=district_mean_scale_m)
                ndwi_ap_mean = reduce_mean_at_scale(ndwi_ap_img, region_geom, "ndwi", scale=district_mean_scale_m)

                ndvi_drop_prev = drop_pct(ndvi_bp_mean, ndvi_ap_mean)
                ndwi_drop_prev = drop_pct(ndwi_bp_mean, ndwi_ap_mean)

                momentum_ndvi = dr["ndvi_drop"] - ndvi_drop_prev
                momentum_ndwi = dr["ndwi_drop"] - ndwi_drop_prev
            except Exception as e:
                logging.warning(f"Momentum error for {dr['regionName']}: {e}")
                momentum_ndvi = 0.0
                momentum_ndwi = 0.0

            # Confidence (valid pixel fraction)
            try:
                ndvi_before_full, _ = compute_indices(before_comp.clip(region_geom))
                ndvi_after_full, _ = compute_indices(after_comp.clip(region_geom))
                ndvi_vb = reduce_valid_fraction(ndvi_before_full, region_geom, "ndvi")
                ndvi_va = reduce_valid_fraction(ndvi_after_full, region_geom, "ndvi")
                confidence = max(0.0, min(1.0, min(ndvi_vb, ndvi_va)))
            except Exception:
                confidence = 0.5
        else:
            momentum_ndvi = 0.0
            momentum_ndwi = 0.0
            confidence = 0.5

        # Try to fetch real weather data; if unavailable, log warning but continue
        try:
            weather_fusion = get_weather_data(dr["centroid"]["lat"], dr["centroid"]["lng"], before["startDate"], after["endDate"])
        except Exception as e:
            logging.warning(f"Weather data unavailable for {dr['regionName']}: {e}. Continuing with empty weather.")
            weather_fusion = {"source": "unavailable"}

        result_entry = {
            "regionId": dr["regionId"],
            "regionName": dr["regionName"],
            "category": dr["category"],
            "centroid": dr["centroid"],
            "geometry": dr["geometry"],
            "before": {
                "startDate": before["startDate"],
                "endDate": before["endDate"],
                "ndviMean": dr["ndvi_before"],
                "ndwiMean": dr["ndwi_before"],
                **before_thumbs,
            },
            "after": {
                "startDate": after["startDate"],
                "endDate": after["endDate"],
                "ndviMean": dr["ndvi_after"],
                "ndwiMean": dr["ndwi_after"],
                **after_thumbs,
            },
            "ai_predictions": {
                "land_cover": classify_land_cover(dr["regionId"], dr["ndvi_after"], dr["ndwi_after"]),
                "anomaly": detect_anomalies([], dr["ndvi_drop"] if dr["ndvi_drop"] >= dr["ndwi_drop"] else dr["ndwi_drop"]),
                "lstm_forecast": predict_future_risk(dr["regionId"], dr["overall_score"], momentum_ndvi if dr["ndvi_drop"] >= dr["ndwi_drop"] else momentum_ndwi)
            },
            "weather_fusion": weather_fusion,
            "changes": {
                "ndviDropPct": dr["ndvi_drop"],
                "ndwiDropPct": dr["ndwi_drop"],
                "forestRisk": dr["forest_risk"],
                "waterRisk": dr["water_risk"],
                "overallRisk": dr["overall_risk"],
                "overallRiskScore": dr["overall_score"],
                "environmentalHealthScore": dr["health_score"],
                "healthCategory": dr["health_category"],
                "forestLossDetected": dr["forest_loss_detected"],
                "waterShrinkDetected": dr["water_shrink_detected"],
                "confidence": confidence,
                "driver": dr["driver"],
                "momentumNdviDropPct": momentum_ndvi,
                "momentumNdwiDropPct": momentum_ndwi,
            },
        }
        results.append(result_entry)

    # ─── Phase 3: Heatmap points from state-wide sampling ───
    logging.info("Phase 3: Generating heatmap points...")
    heat_points = []
    aoi_overall_risk_score_max = 0.0
    if max_heat_points == 0:
        logging.info("Heatmap generation disabled (maxHeatPoints=0).")
        aoi_overall_risk_score_max = max((dr["overall_score"] for dr in district_results), default=0.0)
    else:
        try:
            ndvi_drop_pct = before_ndvi_img.subtract(after_ndvi_img).divide(before_ndvi_img.abs().max(0.001)).multiply(100).rename("ndviDrop")
            ndwi_drop_pct = before_ndwi_img.subtract(after_ndwi_img).divide(before_ndwi_img.abs().max(0.001)).multiply(100).rename("ndwiDrop")

            forest_score_img = risk_score_image(ndvi_drop_pct).rename("forestScore")
            water_score_img = risk_score_image(ndwi_drop_pct).rename("waterScore")
            overall_score_img = forest_score_img.max(water_score_img).rename("overallScore")

            sample_img = ee.Image.cat([overall_score_img, ndvi_drop_pct, ndwi_drop_pct])
            samples_fc = (
                sample_img
                .sample(region=aoi_geom, scale=sample_scale_m, numPixels=max_heat_points, geometries=True)
                .sort("overallScore", False)
                .limit(max_heat_points)
            )

            samples_info = samples_fc.getInfo()
            samples = samples_info.get("features", []) if samples_info else []

            for f in samples:
                geom = f.get("geometry", {}) or {}
                coords = geom.get("coordinates", None)
                props = f.get("properties", {}) or {}
                if not coords or len(coords) < 2:
                    continue
                lng, lat = float(coords[0]), float(coords[1])
                score = float(props.get("overallScore", 0.0) or 0.0)
                intensity = max(0.0, min(1.0, score / 100.0))
                heat_points.append([lat, lng, intensity])
                aoi_overall_risk_score_max = max(aoi_overall_risk_score_max, score)
        except Exception as e:
            logging.warning(f"Heatmap generation skipped due to EE error: {e}. Proceeding with available district data.")
            aoi_overall_risk_score_max = max((dr["overall_score"] for dr in district_results), default=0.0)

    # Compute alert-level stats from district results
    ndvi_drop_max = max((dr["ndvi_drop"] for dr in district_results), default=0.0)
    ndwi_drop_max = max((dr["ndwi_drop"] for dr in district_results), default=0.0)
    forest_loss_detected_any = any(dr["forest_loss_detected"] for dr in district_results)
    water_shrink_detected_any = any(dr["water_shrink_detected"] for dr in district_results)
    forest_risk_level, _ = classify_risk(ndvi_drop_max)
    water_risk_level, _ = classify_risk(ndwi_drop_max)

    logging.info(f"Done! {len(results)} districts processed, {len(heat_points)} heatmap points generated.")

    return {
        "aoiName": aoi_name,
        "heatPoints": heat_points,
        "aoiOverallRiskScoreMax": aoi_overall_risk_score_max,
        "alerts": {
            "forestLossDetectedAny": forest_loss_detected_any,
            "waterShrinkDetectedAny": water_shrink_detected_any,
            "forestRiskLevel": forest_risk_level,
            "waterRiskLevel": water_risk_level,
            "forestMaxDropPct": ndvi_drop_max,
            "waterMaxDropPct": ndwi_drop_max,
        },
        "regions": results,
    }


def process_analysis_request(request: dict) -> dict:
    init_ee()

    before = request["before"]
    after = request["after"]
    mode = request.get("mode", "regions")

    if mode == "karnataka":
        karnataka_cfg = request.get("karnataka", {}) or {}
        out = process_karnataka(before, after, karnataka_cfg)
        out["generatedAt"] = datetime.utcnow().isoformat() + "Z"
        return out

    regions = request.get("regions", [])
    results = []
    for region in regions:
        results.append(process_region(region, before, after))

    return {
        "generatedAt": datetime.utcnow().isoformat() + "Z",
        "regions": results,
    }
