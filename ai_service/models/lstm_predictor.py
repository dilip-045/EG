import torch
import torch.nn as nn
import random
import logging

class MockLSTMPredictor(nn.Module):
    def __init__(self, input_size=2, hidden_size=64, num_layers=2):
        super(MockLSTMPredictor, self).__init__()
        self.lstm = nn.LSTM(input_size, hidden_size, num_layers, batch_first=True)
        self.fc = nn.Linear(hidden_size, 1) # Predicts next risk score

    def forward(self, x):
        pass # Not used directly in this mock wrapper

def predict_future_risk(region_id: str, current_risk_score: float) -> dict:
    """
    Simulates an LSTM time-series forecast to predict the risk score for this region
    over the next 30 days based on recent trend data.
    """
    logging.info(f"Running LSTM time-series prediction for {region_id}")
    
    # Calculate a mock predicted trend (usually worsens slightly without intervention)
    volatility = random.uniform(-5.0, 10.0)
    predicted_score = float(current_risk_score) + volatility
    
    # Clamp to 0-100 bounds
    predicted_score = max(0.0, min(100.0, predicted_score))
    
    trend = "DEGRADING" if predicted_score > current_risk_score else "IMPROVING"
    if abs(predicted_score - current_risk_score) < 2.0:
        trend = "STABLE"

    return {
        "predicted_risk_30d": round(predicted_score, 1),
        "predicted_trend": trend,
        "model": "EcoGuard-LSTM-Forecaster"
    }
