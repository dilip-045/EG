# EcoGuard AI - Step-by-Step Setup & Run Guide

Welcome to the EcoGuard AI platform! This document provides a comprehensive, step-by-step guide to installing dependencies and running all three microservices (Frontend, Backend API Gateway, and Python AI Service) locally on your machine.

---

## 🛑 Prerequisites

Before you begin, ensure you have the following installed on your system:
1. **Node.js** (v18+ recommended)
2. **Python** (v3.10 to v3.12 recommended)
3. **MongoDB** (Running locally on the default port `27017`)
4. **Google Earth Engine API Access** (A Google account authorized for Earth Engine)

---

## 🛠️ Step 1: Initialize Google Earth Engine

Since the AI service pulls actual Sentinel-2 satellite imagery, you must authenticate your local Python environment with Google Earth Engine.

1. Open your terminal or command prompt.
2. Install the Earth Engine command-line tool (if you haven't already):
   ```bash
   pip install earthengine-api
   ```
3. Authenticate your account:
   ```bash
   earthengine authenticate
   ```
   *Follow the URL provided in the terminal to log in with your Google account and paste the authorization code back into the terminal.*

---

## 🚀 Step 2: Start the Python AI Microservice (FastAPI)

This service handles Earth Engine data extraction, PyTorch CNN classification, LSTM forecasting, Sklearn anomaly detection, and PDF report generation.

1. Open a **new terminal window**.
2. Navigate to the `ai_service` folder:
   ```bash
   cd ai_service
   ```
3. Install the required Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Start the FastAPI server on port 5000:
   ```bash
   uvicorn main:app --port 5000 --reload
   ```
   *Leave this terminal open and running.*

---

## 🌐 Step 3: Start the Node.js API Gateway (Backend)

The Node.js backend handles the database connection, user websockets (Socket.IO), email alerts, and acts as a proxy to the Python AI service.

1. Open a **second terminal window**.
2. Navigate to the `backend` folder:
   ```bash
   cd backend
   ```
3. Clone the environment variables (skip if `.env` already exists):
   ```bash
   cp .env.example .env
   ```
   *(Optional)* Open `.env` and set `EE_PROJECT_ID` to your Google Cloud Project ID if Earth Engine fails to find one automatically.
4. Install Node dependencies:
   ```bash
   npm install
   ```
5. Start the Node.js server:
   ```bash
   npm run dev
   ```
   *Leave this terminal open and running. The server should start on port 4000.*

---

## 💻 Step 4: Start the React Frontend

The frontend is a Vite + React application using Mapbox (MapLibre-GL) for immersive 3D heatmaps and interactive dashboards.

1. Open a **third terminal window**.
2. Navigate to the `frontend` folder:
   ```bash
   cd frontend
   ```
3. Clone the environment variables (skip if `.env` already exists):
   ```bash
   cp .env.example .env
   ```
4. Install frontend dependencies (use `--legacy-peer-deps` due to `maplibre-gl` versioning):
   ```bash
   npm install --legacy-peer-deps
   ```
5. Start the Vite development server:
   ```bash
   npm run dev
   ```
   *Leave this terminal open and running.*

---

## 🎉 Step 5: View the Application!

1. Open your web browser.
2. Navigate to **http://localhost:5173** (or the URL Vite provided in the terminal).
3. In the UI, click **"Run Analysis Now"**. 
   - The React frontend will contact the Node.js backend.
   - The local Node.js backend will proxy the deep-learning analytical job to the Python FastAPI service running on port 5000.
   - You can watch the terminal logs in your AI Service window as it fetches satellite data and runs inference!
4. Try clicking on a Region on the map to view the **Advanced AI Analysis** panel, and try chatting with the **EcoGuard AI Assistant** floating in the bottom corner.

### Troubleshooting:
- **`document must have an _id before saving`**: MongoDB is working perfectly but a schema is missing an ID flag. (This was fixed previously but keep an eye out for Mongoose schema changes).
- **`ECONNREFUSED 127.0.0.1:5000`**: Your Python FastAPI service is not running. Check Terminal 1 and make sure `uvicorn` is active.
- **`ee.Initialize: no project found`**: You need to assign a Google Cloud project to your Earth Engine profile. Put `EE_PROJECT_ID=your-project-id` inside the `backend/.env` file.
