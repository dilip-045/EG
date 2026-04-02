from sklearn.ensemble import IsolationForest
import numpy as np
import logging

def detect_anomalies(historical_data: list, current_drop: float) -> dict:
    """
    Uses Scikit-Learn Isolation Forest to detect if the current environmental 
    drop (e.g., NDVI or NDWI) is statistically anomalous compared to the region's baseline.
    """
    if not historical_data or len(historical_data) < 5:
        # Threshold-based fallback when insufficient historical data is available
        is_anomaly = float(current_drop) > 15.0  # simple threshold if lacking data
        return {
            "is_anomaly": bool(is_anomaly),
            "anomaly_score": round(min(0.99, current_drop / 30.0), 3),
            "algorithm": "IsolationForest"
        }
        
    logging.info(f"Fitting IsolationForest on {len(historical_data)} data points")
    
    # Shape data
    X = np.array(historical_data).reshape(-1, 1)
    model = IsolationForest(contamination=0.1, random_state=42)
    model.fit(X)
    
    current_val = np.array([[current_drop]])
    pred = model.predict(current_val)
    score = model.score_samples(current_val)
    
    # predict returns -1 for anomaly, 1 for normal
    is_anomaly = bool(pred[0] == -1)
    
    # Normalize score (score_samples returns negative values)
    normalized_score = abs(float(score[0])) / 10.0
    
    return {
        "is_anomaly": is_anomaly,
        "anomaly_score": round(min(0.99, max(0.01, normalized_score)), 3),
        "algorithm": "IsolationForest"
    }
