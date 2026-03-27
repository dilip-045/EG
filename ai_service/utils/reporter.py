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
