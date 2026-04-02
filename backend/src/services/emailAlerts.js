const nodemailer = require('nodemailer');

function getTransport() {
  const {
    EMAIL_HOST,
    EMAIL_PORT,
    EMAIL_USER,
    EMAIL_PASS,
    EMAIL_FROM,
    EMAIL_SECURE,
  } = process.env;

  if (!EMAIL_HOST || !EMAIL_PORT || !EMAIL_USER || !EMAIL_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: EMAIL_HOST,
    port: Number(EMAIL_PORT),
    secure: EMAIL_SECURE === 'true',
    auth: { user: EMAIL_USER, pass: EMAIL_PASS },
  });
}

async function sendAlertEmail({ to, subject, html }) {
  const transport = getTransport();
  if (!transport) {
    return { sent: false, reason: 'Email transport not configured' };
  }

  const from = process.env.EMAIL_FROM || process.env.EMAIL_USER;
  const info = await transport.sendMail({ from, to, subject, html });
  return { sent: true, providerMessageId: info?.messageId || null };
}

function buildAlertEmailHtml({ regionName, type, level, message, beforeAfterRange, centroid, changes }) {
  const hasNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const fmtNum = (v, digits = 2) => (hasNum(v) ? Number(v).toFixed(digits) : 'N/A');
  const color = level === 'Red' ? '#ef4444' : level === 'Yellow' ? '#f59e0b' : '#22c55e';
  const statusLabel = level === 'Red' ? '🚨 DANGER' : level === 'Yellow' ? '⚠️ WARNING' : '✅ SAFE';
  const lat = fmtNum(centroid?.lat, 4);
  const lng = fmtNum(centroid?.lng, 4);
  const ndviDrop = fmtNum(changes?.ndviDropPct, 2);
  const ndwiDrop = fmtNum(changes?.ndwiDropPct, 2);
  const riskScore = hasNum(changes?.overallRiskScore) ? Math.round(changes.overallRiskScore) : 'N/A';
  const forestRisk = changes?.forestRisk || 'N/A';
  const waterRisk = changes?.waterRisk || 'N/A';
  const overallRisk = changes?.overallRisk || 'N/A';
  const safeType = String(type || 'UNKNOWN').replaceAll('_', ' ');
  const safeRegionName = regionName || 'Unknown Region';
  const safeRange = beforeAfterRange || 'N/A';
  const safeMessage = message || 'No AI assessment available.';
  
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
      <div style="background: #1e293b; padding: 20px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 22px;">🌍 EcoGuard AI Alert</h1>
        <p style="color: #94a3b8; margin: 5px 0 0 0; font-size: 13px;">Environmental Risk Monitoring System</p>
      </div>
      
      <div style="padding: 24px;">
        <div style="background: ${color}15; border-left: 4px solid ${color}; padding: 14px; border-radius: 0 6px 6px 0; margin-bottom: 20px;">
          <div style="font-size: 18px; font-weight: bold; color: ${color};">${statusLabel}</div>
          <div style="font-size: 14px; color: #334155; margin-top: 4px;">${safeType}</div>
        </div>
        
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr>
            <td style="padding: 8px 0; color: #64748b; width: 140px;">Region Name:</td>
            <td style="padding: 8px 0; font-weight: bold; color: #1e293b;">${safeRegionName}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">Location:</td>
            <td style="padding: 8px 0; color: #1e293b;">Lat: ${lat}, Lng: ${lng}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">Risk Score:</td>
            <td style="padding: 8px 0; font-weight: bold; color: ${color};">${riskScore} / 100</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">NDVI Drop:</td>
            <td style="padding: 8px 0; color: #1e293b;">${ndviDrop}%</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">NDWI Drop:</td>
            <td style="padding: 8px 0; color: #1e293b;">${ndwiDrop}%</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">Forest Risk:</td>
            <td style="padding: 8px 0; color: #1e293b;">${forestRisk}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">Water Risk:</td>
            <td style="padding: 8px 0; color: #1e293b;">${waterRisk}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">Overall Risk:</td>
            <td style="padding: 8px 0; color: #1e293b;">${overallRisk}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #64748b;">Analysis Window:</td>
            <td style="padding: 8px 0; color: #1e293b;">${safeRange}</td>
          </tr>
        </table>
        
        <div style="margin-top: 16px; padding: 12px; background: #f8fafc; border-radius: 6px;">
          <div style="font-weight: bold; color: #475569; margin-bottom: 6px;">AI Assessment:</div>
          <div style="color: #334155; font-size: 13px;">${safeMessage}</div>
        </div>
      </div>
      
      <div style="background: #f1f5f9; padding: 14px; text-align: center; font-size: 11px; color: #94a3b8;">
        EcoGuard AI • Automated Environmental Alert • Do not reply
      </div>
    </div>
  `;
}

module.exports = { sendAlertEmail, buildAlertEmailHtml };

