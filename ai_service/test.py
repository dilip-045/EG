import os
import requests
from utils.gee_client import get_thumb_urls, get_s2_composite, get_karnataka_districts
import ee

ee.Initialize(project='ai-sandbox-company-33')
districts = get_karnataka_districts()
dist = districts[0] # Bengaluru Urban

region_geom = ee.Geometry(dist["geometry"])
comp = get_s2_composite(region_geom, "2024-01-01", "2024-01-31")
thumbs, _, _ = get_thumb_urls(comp, region_geom)

print("Thumb URLs generated:")
print(thumbs)

# Try downloading the first thumb
url = thumbs.get("trueColorThumbUrl")
if url:
    print("Testing trueColorThumbUrl download...")
    resp = requests.get(url, timeout=10)
    print("Status:", resp.status_code)
    if resp.status_code != 200:
        print("Response:", resp.text)
