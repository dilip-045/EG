from fastapi import APIRouter
from pydantic import BaseModel
from typing import List, Optional, Any, Dict
from utils.gee_client import process_analysis_request

router = APIRouter()

class AnalysisRequest(BaseModel):
    mode: str = "regions"
    regions: Optional[List[Dict[str, Any]]] = None
    karnataka: Optional[Dict[str, Any]] = None
    before: Dict[str, str]
    after: Dict[str, str]

@router.post("/analysis/run")
def run_analysis_endpoint(request: AnalysisRequest):
    """
    Main endpoint replacing the former run.py CLI script.
    Provides data fusion and uses isolated modules.
    """
    try:
        results = process_analysis_request(request.model_dump())
        return results
    except Exception as e:
        import traceback
        # Return 500 error if exception occurs
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=str(e))

class ReportRequest(BaseModel):
    generatedAt: Optional[str] = None
    regions: List[Dict[str, Any]]

from fastapi.responses import Response

@router.post("/analysis/report")
def generate_report_endpoint(request: ReportRequest):
    try:
        from utils.reporter import generate_pdf_report
        pdf_bytes = generate_pdf_report(request.model_dump())
        return Response(content=pdf_bytes, media_type="application/pdf")
    except Exception as e:
        import traceback
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=str(e))

class SummaryReportRequest(BaseModel):
    generatedAt: Optional[str] = None
    type: str
    totalAnalysisRuns: int
    avgForestDrop: float
    avgWaterDrop: float
    topRiskRegions: List[Dict[str, Any]]
    alertsSummary: Dict[str, int]

@router.post("/analysis/report/summary")
def generate_summary_report_endpoint(request: SummaryReportRequest):
    try:
        from utils.reporter import generate_summary_pdf_report
        pdf_bytes = generate_summary_pdf_report(request.model_dump())
        return Response(content=pdf_bytes, media_type="application/pdf")
    except Exception as e:
        import traceback
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=str(e))

class PredictRiskRequest(BaseModel):
    regionId: str
    currentScore: float
    momentumDrop: float
    history: List[float] = []

@router.post("/analysis/predict-risk")
def predict_risk_endpoint(request: PredictRiskRequest):
    try:
        from models.lstm_predictor import predict_future_risk
        from models.anomaly import detect_anomalies
        
        forecast = predict_future_risk(
            request.regionId, 
            request.currentScore, 
            request.momentumDrop
        )
        
        history = request.history
        anomaly = detect_anomalies(history, request.currentScore)
        
        return {
            "forecast": forecast,
            "anomaly": anomaly
        }
    except Exception as e:
        import traceback
        from fastapi import HTTPException
        raise HTTPException(status_code=500, detail=str(e))
