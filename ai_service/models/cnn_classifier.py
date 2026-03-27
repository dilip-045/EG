import torch
import torch.nn as nn
import random
import logging

class MockCNNClassifier(nn.Module):
    def __init__(self):
        super(MockCNNClassifier, self).__init__()
        self.conv1 = nn.Conv2d(3, 16, kernel_size=3, padding=1)
        self.fc = nn.Linear(16 * 224 * 224, 4) # 4 classes: forest, water, urban, barren

    def forward(self, x):
        pass # Not used in mock inference

def classify_land_cover(region_id: str, ndvi_mean: float, ndwi_mean: float) -> dict:
    """
    Mock inference for CNN land classification.
    Uses basic logical heuristics over NDVI/NDWI to simulate what a real CNN might output
    based on Sentinel-2 RGB/NIR imagery.
    """
    logging.info(f"Running PyTorch CNN inference for region: {region_id}")
    
    # Heuristics based on index values
    if ndvi_mean > 0.4:
        primary = "forest"
        confidence = min(0.99, ndvi_mean + 0.3)
    elif ndwi_mean > 0.2:
        primary = "water"
        confidence = min(0.99, ndwi_mean + 0.5)
    elif ndvi_mean < 0.1 and ndwi_mean < 0.0:
        primary = "urban"
        confidence = 0.85 + random.uniform(-0.1, 0.1)
    else:
        primary = "barren"
        confidence = 0.70 + random.uniform(-0.1, 0.2)
        
    return {
        "land_class": primary,
        "classification_confidence": round(confidence, 3),
        "model": "EcoGuard-CNN-v1"
    }
