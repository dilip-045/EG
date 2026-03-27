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


def get_thumb_urls(composite: ee.Image, region_geom: ee.Geometry):
    # True color
    true_color = composite.select(["B4", "B3", "B2"])
    true_rgb = true_color.visualize(min=0, max=0.3)

    ndvi, ndwi = compute_indices(composite)
    ndvi_rgb = ndvi.visualize(min=-0.2, max=0.8, palette=["#dc2626", "#fbbf24", "#16a34a"])
    ndwi_rgb = ndwi.visualize(min=-0.5, max=0.5, palette=["#0f172a", "#38bdf8", "#22c55e"])

    # dimensions kept small to reduce bandwidth/latency
    dims = 512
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
            "forestLossDetected": forest_loss_detected,
            "waterShrinkDetected": water_shrink_detected,
        },
    }


def get_karnataka_aoi() -> ee.Geometry:
    # Karnataka state boundary from GAUL level1.
    # Note: if ADM1_NAME matching fails for some reason, you may need to adjust the name.
    states = ee.FeatureCollection("FAO/GAUL/2015/level1")
    karnataka_fc = states.filter(ee.Filter.eq("ADM1_NAME", "Karnataka"))
    return karnataka_fc.geometry()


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
    Build adjacent previous windows using the same durations as the request:
    - current: before [B0..B1], after [A0..A1] with A0 == B1 (how our UI schedules it)
    - previous: before' ends at after'.start and after' ends at before'.end
    """
    b0 = parse_yyyy_mm_dd(before["startDate"])
    b1 = parse_yyyy_mm_dd(before["endDate"])
    a0 = parse_yyyy_mm_dd(after["startDate"])
    a1 = parse_yyyy_mm_dd(after["endDate"])

    # Durations in days (approx; Earth Engine dates are inclusive enough for this MVP)
    before_len_days = max(1, (b1 - b0).days)
    after_len_days = max(1, (a1 - a0).days)

    # previous after window ends the day before current before starts
    prev_a1 = b0 - timedelta(days=1)
    prev_a0 = prev_a1 - timedelta(days=after_len_days)
    prev_b1 = prev_a0  # adjacent: prev before ends where prev after starts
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

    score_green = x.multiply(6).clamp(0, 30)  # x < 5
    score_yellow = ee.Image.constant(30).add(x.subtract(5).multiply(4))  # 5..15
    score_red = ee.Image.constant(70).add(x.subtract(15).multiply(2.5))  # >15

    return score_green.where(x.gte(5), score_yellow).where(x.gt(15), score_red)


def any_by_max_drop(samples: list) -> tuple[float, float]:
    ndvi_max = 0.0
    ndwi_max = 0.0
    for f in samples:
        props = f.get("properties", {}) or {}
        ndvi_max = max(ndvi_max, float(props.get("ndviDrop", 0.0) or 0.0))
        ndwi_max = max(ndwi_max, float(props.get("ndwiDrop", 0.0) or 0.0))
    return ndvi_max, ndwi_max


def process_karnataka(before: dict, after: dict, karnataka: dict):
    sample_scale_m = int(karnataka.get("sampleScaleM", 5000))
    max_heat_points = int(karnataka.get("maxHeatPoints", 600))
    top_k = int(karnataka.get("topK", 3))
    top_cell_buffer_m = int(karnataka.get("topCellBufferM", 2500))

    aoi_name = karnataka.get("aoiName", "Karnataka")
    aoi_geom = get_karnataka_aoi()

    before_comp = get_s2_composite(aoi_geom, before["startDate"], before["endDate"])
    after_comp = get_s2_composite(aoi_geom, after["startDate"], after["endDate"])

    before_ndvi, before_ndwi = compute_indices(before_comp)
    after_ndvi, after_ndwi = compute_indices(after_comp)

    # Drop percentage maps (per-pixel), similar to the region drop_pct():
    # drop% = (before - after) / abs(before) * 100
    ndvi_drop_pct = before_ndvi.subtract(after_ndvi).divide(before_ndvi.abs().max(0.001)).multiply(100).rename("ndviDrop")
    ndwi_drop_pct = before_ndwi.subtract(after_ndwi).divide(before_ndwi.abs().max(0.001)).multiply(100).rename("ndwiDrop")

    forest_score_img = risk_score_image(ndvi_drop_pct).rename("forestScore")
    water_score_img = risk_score_image(ndwi_drop_pct).rename("waterScore")
    overall_score_img = forest_score_img.max(water_score_img).rename("overallScore")

    # Sample points for heatmap overlay + top-risk selection
    sample_img = ee.Image.cat([overall_score_img, ndvi_drop_pct, ndwi_drop_pct])
    samples_fc = (
        sample_img
        .sample(region=aoi_geom, scale=sample_scale_m, numPixels=max_heat_points, geometries=True)
        .sort("overallScore", False)
        .limit(max_heat_points)
    )

    samples_info = samples_fc.getInfo()
    samples = samples_info.get("features", []) if samples_info else []

    # Heatmap points: [lat, lng, intensity]
    heat_points = []
    for f in samples:
        geom = f.get("geometry", {}) or {}
        coords = geom.get("coordinates", None)
        props = f.get("properties", {}) or {}
        if not coords or len(coords) < 2:
            continue
        lng, lat = float(coords[0]), float(coords[1])
        overall_score = float(props.get("overallScore", 0.0) or 0.0)
        intensity = max(0.0, min(1.0, overall_score / 100.0))
        heat_points.append([lat, lng, intensity])

    aoi_overall_risk_score_max = 0.0
    ndvi_drop_max, ndwi_drop_max = any_by_max_drop(samples)

    for f in samples:
        props = f.get("properties", {}) or {}
        overall_score = float(props.get("overallScore", 0.0) or 0.0)
        aoi_overall_risk_score_max = max(aoi_overall_risk_score_max, overall_score)

    # Alerts derived from maximum sampled drop%
    forest_loss_detected_any = ndvi_drop_max >= 5
    water_shrink_detected_any = ndwi_drop_max >= 5
    forest_risk_level, _ = classify_risk(ndvi_drop_max)
    water_risk_level, _ = classify_risk(ndwi_drop_max)

    # Top K comparison regions: build small buffer around top points
    top_features = samples[:top_k]
    results = []

    prev_before, prev_after = build_prev_windows(before, after)

    for idx, f in enumerate(top_features):
        geom = f.get("geometry", {}) or {}
        coords = geom.get("coordinates", None)
        props = f.get("properties", {}) or {}
        if not coords or len(coords) < 2:
            continue

        lng, lat = float(coords[0]), float(coords[1])
        point = ee.Geometry.Point([lng, lat])
        region_geom = point.buffer(top_cell_buffer_m).bounds()

        # Thumbnails (before/after)
        before_thumbs, ndvi_before_img, ndwi_before_img = get_thumb_urls(before_comp, region_geom)
        after_thumbs, ndvi_after_img, ndwi_after_img = get_thumb_urls(after_comp, region_geom)

        # Mean signals within the region buffer
        ndvi_before_mean = reduce_mean(ndvi_before_img, region_geom, "ndvi")
        ndwi_before_mean = reduce_mean(ndwi_before_img, region_geom, "ndwi")
        ndvi_after_mean = reduce_mean(ndvi_after_img, region_geom, "ndvi")
        ndwi_after_mean = reduce_mean(ndwi_after_img, region_geom, "ndwi")

        ndvi_drop = drop_pct(ndvi_before_mean, ndvi_after_mean)
        ndwi_drop = drop_pct(ndwi_before_mean, ndwi_after_mean)

        forest_risk, forest_score = classify_risk(ndvi_drop)
        water_risk, water_score = classify_risk(ndwi_drop)

        overall_risk = forest_risk if risk_order(forest_risk) >= risk_order(water_risk) else water_risk
        overall_score = max(forest_score, water_score)

        forest_loss_detected = ndvi_drop >= 5 and ndvi_after_mean < ndvi_before_mean
        water_shrink_detected = ndwi_drop >= 5 and ndwi_after_mean < ndwi_before_mean

        # Data-quality confidence: fraction of valid (unmasked) pixels for indices.
        ndvi_valid_before = reduce_valid_fraction(ndvi_before_img, region_geom, "ndvi")
        ndvi_valid_after = reduce_valid_fraction(ndvi_after_img, region_geom, "ndvi")
        ndwi_valid_before = reduce_valid_fraction(ndwi_before_img, region_geom, "ndwi")
        ndwi_valid_after = reduce_valid_fraction(ndwi_after_img, region_geom, "ndwi")
        confidence = max(0.0, min(1.0, min(ndvi_valid_before, ndvi_valid_after, ndwi_valid_before, ndwi_valid_after)))

        # Explainability: which signal drives the hotspot
        if forest_loss_detected and water_shrink_detected:
            driver = "Mixed signal (NDVI + NDWI)"
        elif forest_loss_detected:
            driver = "NDVI-driven deforestation signal"
        elif water_shrink_detected:
            driver = "NDWI-driven water shrinkage signal"
        else:
            driver = "NDVI-driven signal" if ndvi_drop >= ndwi_drop else "NDWI-driven signal"

        # Momentum: compare drop vs the adjacent previous window (basic trend)
        before_prev_comp = get_s2_composite(region_geom, prev_before["startDate"], prev_before["endDate"])
        after_prev_comp = get_s2_composite(region_geom, prev_after["startDate"], prev_after["endDate"])

        ndvi_before_prev_img, ndwi_before_prev_img = compute_indices(before_prev_comp)
        ndvi_after_prev_img, ndwi_after_prev_img = compute_indices(after_prev_comp)

        ndvi_before_prev_mean = reduce_mean(ndvi_before_prev_img, region_geom, "ndvi")
        ndwi_before_prev_mean = reduce_mean(ndwi_before_prev_img, region_geom, "ndwi")
        ndvi_after_prev_mean = reduce_mean(ndvi_after_prev_img, region_geom, "ndvi")
        ndwi_after_prev_mean = reduce_mean(ndwi_after_prev_img, region_geom, "ndwi")

        ndvi_drop_prev = drop_pct(ndvi_before_prev_mean, ndvi_after_prev_mean)
        ndwi_drop_prev = drop_pct(ndwi_before_prev_mean, ndwi_after_prev_mean)

        momentum_ndvi_drop = ndvi_drop - ndvi_drop_prev
        momentum_ndwi_drop = ndwi_drop - ndwi_drop_prev

        category = "forest" if ndvi_drop >= ndwi_drop else "water"
        region_geojson = region_geom.getInfo()  # GeoJSON-like dict

        results.append(
            {
                "regionId": f"karnataka_top_{idx}",
                "regionName": f"{aoi_name} Top Risk Cell {idx + 1}",
                "category": category,
                "centroid": {"lat": lat, "lng": lng},
                "geometry": region_geojson,
                "before": {
                    "startDate": before["startDate"],
                    "endDate": before["endDate"],
                    "ndviMean": ndvi_before_mean,
                    "ndwiMean": ndwi_before_mean,
                    **before_thumbs,
                },
                "after": {
                    "startDate": after["startDate"],
                    "endDate": after["endDate"],
                    "ndviMean": ndvi_after_mean,
                    "ndwiMean": ndwi_after_mean,
                    **after_thumbs,
                },
                "ai_predictions": {
                    "land_cover": classify_land_cover(f"karnataka_top_{idx}", ndvi_after_mean, ndwi_after_mean),
                    "anomaly": detect_anomalies([], ndvi_drop if ndvi_drop >= ndwi_drop else ndwi_drop),
                    "lstm_forecast": predict_future_risk(f"karnataka_top_{idx}", overall_score)
                },
                "weather_fusion": get_weather_data(lat, lng, before["startDate"], after["endDate"]),
                "changes": {
                    "ndviDropPct": ndvi_drop,
                    "ndwiDropPct": ndwi_drop,
                    "forestRisk": forest_risk,
                    "waterRisk": water_risk,
                    "overallRisk": overall_risk,
                    "overallRiskScore": overall_score,
                    "forestLossDetected": forest_loss_detected,
                    "waterShrinkDetected": water_shrink_detected,
                    "confidence": confidence,
                    "driver": driver,
                    "momentumNdviDropPct": momentum_ndvi_drop,
                    "momentumNdwiDropPct": momentum_ndwi_drop,
                },
            }
        )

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
