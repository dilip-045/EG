

# EcoGuard AI Enterprise - Deforestation & Water Resource Risk Engine

EcoGuard AI is a sophisticated MERN + FastAPI microservice application that fuses **Google Earth Engine (Sentinel-2)** satellite imagery with advanced machine learning pipelines (PyTorch CNNs, LSTMs, and Sklearn Isolation Forests) to predict environmental degradation.

*This project has been upgraded to an enterprise-grade AI architecture featuring a maplibre-gl Mapbox frontend, Node.js API Gateway, and a 100% Python AI processing microservice.*

## Features
- **Real-Time Satellite Data**: Pulls Sentinel-2 True Color, NDVI, and NDWI indices securely from Google Earth Engine.
- **Advanced AI Inferences**:
  - `CNN`: Contextual land-cover classification.
  - `LSTM`: 30-day time-series forecasting of risk factors.
  - `Isolation Forest`: Statistical anomaly detection in historical NDVI patterns.
- **Data Fusion**: Fuses geospatial vectors with near-real-time Climatology & Weather metrics.
- **Immersive 3D UI**: Mapbox/MapLibre dynamic Heatmap visualization and circular radius zones.
- **Generative AI Chatbot**: Built-in chatbot widget for contextual analytics queries.
- **Automated Reporting**: Python ReportLab integration for 1-click PDF exporting of regional changes.

## 📖 How to Run the Project

Due to the Microservices architecture, you will need to start three separate servers (Frontend, Backend, and AI Service). 

**We have compiled a complete walkthough for initializing the databases, python environments, and react servers here:**

### 👉 [Click here for the Step-By-Step Setup & Run Guide](./SETUP_AND_RUN_GUIDE.md)

---

## System Architecture Diagram
```text
┌─────────────────┐       ┌─────────────────┐        ┌──────────────────┐
│   React (Vite)  │ HTTP  │  Node.js API    │  HTTP  │ FastAPI Python   │
│   + Mapbox GL   ├──────►│  Gateway        ├───────►│ AI Microservice  │
│   + Chat UI     │       │  + MongoDB      │        │ + PyTorch Models │
└─────────────────┘       └─────────────────┘        └────────┬─────────┘
                                                              │
                                                              ▼
                                                     ┌──────────────────┐
                                                     │ Google Earth P.  │
                                                     │ Sentinel-2 Data  │
                                                     └──────────────────┘
```
