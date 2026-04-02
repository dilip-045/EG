import requests

url = "http://127.0.0.1:5000/api/analysis/run"
payload = {
    "mode": "karnataka",
    "karnataka": {
        "topK": 1,
        "maxHeatPoints": 10
    },
    "before": {
        "startDate": "2024-01-01",
        "endDate": "2024-01-31"
    },
    "after": {
        "startDate": "2024-02-01",
        "endDate": "2024-02-28"
    }
}

print("Pinging AI service...")
try:
    response = requests.post(url, json=payload, timeout=600)
    print("Status:", response.status_code)
    try:
        print("Response JSON:", response.json())
    except Exception as e:
        print("Response Text:", response.text)
except Exception as e:
    print("Error:", e)
