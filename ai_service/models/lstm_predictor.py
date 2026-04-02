import logging
import numpy as np
from sklearn.linear_model import LinearRegression

def predict_future_risk(region_id: str, current_risk_score: float, momentum_drop: float = 0.0) -> dict:
    """
    Fits a Scikit-Learn LinearRegression model against the risk trajectory to forecast the next 30 days.
    If full history data isn't provided, uses the momentum drop to reconstruct recent trajectory.
    """
    logging.info(f"Running Linear Regression time-series prediction for {region_id}")
    
    # Reconstruct last 3 logical points (t-2, t-1, t0) based on momentum trajectory
    # If momentum_drop is positive, risk grew by that much recently.
    # We map momentum_drop directly into recent score escalation logic.
    t0 = current_risk_score
    t_minus_1 = max(0.0, current_risk_score - (momentum_drop * 1.5))
    t_minus_2 = max(0.0, t_minus_1 - (momentum_drop * 1.0))
    
    y = np.array([t_minus_2, t_minus_1, t0]).reshape(-1, 1)
    X = np.array([0, 1, 2]).reshape(-1, 1) # time steps
    
    model = LinearRegression()
    model.fit(X, y)
    
    # Predict step 3 (next month equivalent)
    predicted_score = float(model.predict([[3]])[0][0])
    predicted_score = max(0.0, min(100.0, predicted_score))
    
    slope = float(model.coef_[0][0])
    
    if slope > 3.0:
        trend = "SHARPLY DEGRADING"
    elif slope > 0.5:
        trend = "DEGRADING"
    elif slope < -1.0:
        trend = "IMPROVING"
    else:
        trend = "STABLE"

    return {
        "predicted_risk_30d": round(predicted_score, 1),
        "predicted_trend": trend,
        "model": "EcoGuard-Sklearn-LinReg"
    }
