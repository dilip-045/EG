import io
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

def generate_pdf_report(analysis_data: dict) -> bytes:
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter
    
    c.setFont("Helvetica-Bold", 16)
    c.drawString(50, height - 50, "EcoGuard AI Environmental Risk Report")
    
    c.setFont("Helvetica", 12)
    c.drawString(50, height - 80, f"Generated At: {analysis_data.get('generatedAt', 'Unknown')}")
    
    y = height - 120
    
    regions = analysis_data.get("regions", [])
    if not regions:
        c.drawString(50, y, "No regional data available.")
    else:
        for r in regions:
            if y < 100:
                c.showPage()
                y = height - 50
                c.setFont("Helvetica", 12)
                
            c.setFont("Helvetica-Bold", 12)
            c.drawString(50, y, f"Region: {r.get('regionName', 'Unknown')}")
            y -= 20
            
            c.setFont("Helvetica", 10)
            changes = r.get("changes", {})
            c.drawString(70, y, f"Overall Risk: {changes.get('overallRisk', 'N/A')} (Score: {changes.get('overallRiskScore', 'N/A')})")
            y -= 15
            c.drawString(70, y, f"NDVI Drop (Forest Loss): {round(changes.get('ndviDropPct', 0), 2)}%")
            y -= 15
            c.drawString(70, y, f"NDWI Drop (Water Shrink): {round(changes.get('ndwiDropPct', 0), 2)}%")
            y -= 15
            
            ai = r.get("ai_predictions", {})
            if ai:
                lc = ai.get("land_cover", {})
                c.drawString(70, y, f"AI Land Cover: {lc.get('land_class', 'N/A').upper()} (Conf: {lc.get('classification_confidence', 'N/A')})")
                y -= 15
                
                lstm = ai.get("lstm_forecast", {})
                c.drawString(70, y, f"LSTM Forecast: Trend {lstm.get('predicted_trend', 'N/A')} | 30d Risk: {lstm.get('predicted_risk_30d', 'N/A')}")
                y -= 15
                
                anom = ai.get("anomaly", {})
                c.drawString(70, y, f"Anomaly Detected: {'Yes' if anom.get('is_anomaly') else 'No'} (Score: {anom.get('anomaly_score', 'N/A')})")
                y -= 15
            y -= 10
            
    c.save()
    pdf = buffer.getvalue()
    buffer.close()
    return pdf

def generate_summary_pdf_report(summary_data: dict) -> bytes:
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=letter)
    width, height = letter
    
    report_type = summary_data.get("type", "Periodic")
    
    c.setFont("Helvetica-Bold", 18)
    c.drawString(50, height - 50, f"EcoGuard AI {report_type} Summary Report")
    
    c.setFont("Helvetica", 12)
    c.drawString(50, height - 80, f"Generated At: {summary_data.get('generatedAt', 'Unknown')}")
    
    y = height - 120
    
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, y, "Global Statistics")
    y -= 25
    
    c.setFont("Helvetica", 12)
    c.drawString(70, y, f"Total Analysis Runs: {summary_data.get('totalAnalysisRuns', 0)}")
    y -= 20
    c.drawString(70, y, f"Average Forest Loss (NDVI Drop): {round(summary_data.get('avgForestDrop', 0), 2)}%")
    y -= 20
    c.drawString(70, y, f"Average Water Shrinkage (NDWI Drop): {round(summary_data.get('avgWaterDrop', 0), 2)}%")
    y -= 30
    
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, y, "Alerts Summary")
    y -= 25
    c.setFont("Helvetica", 12)
    alerts = summary_data.get("alertsSummary", {})
    for level, count in alerts.items():
        c.drawString(70, y, f"{level} Alerts: {count}")
        y -= 20
    y -= 10
    
    c.setFont("Helvetica-Bold", 14)
    c.drawString(50, y, "Top High-Risk Regions")
    y -= 25
    c.setFont("Helvetica", 12)
    regions = summary_data.get("topRiskRegions", [])
    if not regions:
        c.drawString(70, y, "No high-risk regions recorded during this period.")
    else:
        for r in regions:
            if y < 100:
                c.showPage()
                y = height - 50
                c.setFont("Helvetica", 12)
            c.drawString(70, y, f"• {r.get('regionName', 'Unknown')} (Score: {r.get('score', 0)}) - Category: {r.get('healthCategory', 'N/A')}")
            y -= 20
    
    c.save()
    pdf = buffer.getvalue()
    buffer.close()
    return pdf
