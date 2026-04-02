import ee
from utils.gee_client import get_karnataka_districts, get_thumb_urls, compute_indices

ee.Initialize(project='ai-sandbox-company-33')
districts = get_karnataka_districts()
geom = ee.Geometry(districts[0]["geometry"])

# Test normal (what we do now) vs limit
s2 = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
filtered = s2.filterBounds(geom).filterDate('2024-01-01', '2024-01-31').filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 30))

def mask_clouds(image):
    qa = image.select("QA60")
    cloud_mask = 1 << 10
    cirrus_mask = 1 << 11
    mask = qa.bitwiseAnd(cloud_mask).eq(0).And(qa.bitwiseAnd(cirrus_mask).eq(0))
    return image.updateMask(mask).divide(10000)

print("Starting generation...")

try:
    # Try limiting to max 5 images and mosaic it, just for thumbnail
    fast_comp = filtered.map(mask_clouds).limit(5).mosaic()
    fast_thumbs, _, _ = get_thumb_urls(fast_comp, geom)
    print("Fast thumbnails:", fast_thumbs)
except Exception as e:
    print("Error getting fast thumbs:", e)

try:
    # Original way
    slow_comp = filtered.map(mask_clouds).median()
    slow_thumbs, _, _ = get_thumb_urls(slow_comp, geom)
    print("Slow thumbnails:", slow_thumbs)
except Exception as e:
    print("Error getting slow thumbs:", e)
