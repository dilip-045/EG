import random
import logging

def get_weather_data(lat: float, lng: float, start_date: str, end_date: str) -> dict:
    """
    Integrates external data sources (e.g., Open-Meteo, NOAA) 
    to provide weather context for the Earth Engine signal.
    """
    logging.info(f"Fusing external weather data for {lat}, {lng}")
    
    # Mock Open-Meteo response
    # In production, this would make an HTTPS request to an open API
    return {
        "avg_temp_c": round(random.uniform(25.0, 40.0), 1),
        "total_precipitation_mm": round(random.uniform(0.0, 150.0), 1),
        "drought_index": round(random.uniform(0.0, 1.0), 2)
    }
