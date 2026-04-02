import logging
import requests

def get_weather_data(lat: float, lng: float, start_date: str, end_date: str) -> dict:
    """
    Fetches real weather data from the Open-Meteo API (free, no API key required).
    Provides temperature, precipitation, and drought index for environmental context.
    """
    logging.info(f"Fetching real weather data from Open-Meteo for {lat:.4f}, {lng:.4f}")

    try:
        url = (
            f"https://api.open-meteo.com/v1/forecast"
            f"?latitude={lat}&longitude={lng}"
            f"&daily=temperature_2m_mean,precipitation_sum"
            f"&start_date={start_date}&end_date={end_date}"
            f"&timezone=Asia/Kolkata"
        )
        # Keep weather enrichment non-blocking for the main analysis path.
        resp = requests.get(url, timeout=(2, 3))
        resp.raise_for_status()
        data = resp.json()

        daily = data.get("daily", {})
        temps = [t for t in (daily.get("temperature_2m_mean") or []) if t is not None]
        precips = [p for p in (daily.get("precipitation_sum") or []) if p is not None]

        avg_temp = round(sum(temps) / len(temps), 1) if temps else 0.0
        total_precip = round(sum(precips), 1) if precips else 0.0

        # Simple drought index: low precipitation + high temp = high drought risk (0-1 scale)
        # Normalize: precip < 10mm over period = high drought, > 200mm = low drought
        precip_factor = max(0.0, min(1.0, 1.0 - (total_precip / 200.0)))
        temp_factor = max(0.0, min(1.0, (avg_temp - 20.0) / 25.0)) if avg_temp > 20 else 0.0
        drought_index = round((precip_factor * 0.7) + (temp_factor * 0.3), 2)

        return {
            "avg_temp_c": avg_temp,
            "total_precipitation_mm": total_precip,
            "drought_index": drought_index,
            "source": "Open-Meteo"
        }
    except Exception as e:
        logging.error(f"Open-Meteo API failed for {lat:.4f}, {lng:.4f}: {e}")
        # Log error but return partial data instead of failing the entire run
        logging.info("Continuing analysis with unavailable weather data.")
        return {
            "avg_temp_c": None,
            "total_precipitation_mm": None,
            "drought_index": None,
            "source": "unavailable"
        }
