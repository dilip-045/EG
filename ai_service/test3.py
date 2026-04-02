import ee
from utils.gee_client import get_karnataka_districts, get_thumb_urls

ee.Initialize(project='seismic-plexus-491410-p7')
districts = get_karnataka_districts()
geom = ee.Geometry(districts[0]["geometry"])

# Test limitations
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
    # Use mosaic Instead of limit + median
    fast_comp = filtered.map(mask_clouds).mosaic()
    print("Generating fast thumbs with mosaic...")
    fast_thumbs, _, _ = get_thumb_urls(fast_comp, geom)
    print("Fast thumbnails:", fast_thumbs)
except Exception as e:
    print("Error getting fast thumbs:", e)

print("Finished test")
