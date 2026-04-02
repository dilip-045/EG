import React, { useEffect, useMemo, useState, useCallback } from 'react';
import RiskTrendsChart from './RiskTrendsChart.jsx';

function SafeImg({ src, alt, className, style }) {
  const [errored, setErrored] = useState(false);
  const handleError = useCallback(() => setErrored(true), []);

  if (!src || errored) {
    return (
      <div
        className={className}
        style={{
          ...style,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0f172a',
          color: '#94a3b8',
          fontSize: '12px',
          textAlign: 'center',
          padding: '12px'
        }}
      >
        Real satellite imagery unavailable for this area and date range.
      </div>
    );
  }

  return <img className={className} src={src} alt={alt} style={style} onError={handleError} />;
}

const SCORE_LEVEL = (score) => {
  if (score < 30) return 'Green';
  if (score < 70) return 'Yellow';
  return 'Red';
};

function trendForecast(series) {
  // series items: { createdAt, overallRiskScore, forestRisk, waterRisk, ... }
  const points = series
    .filter((x) => typeof x.overallRiskScore === 'number')
    .slice()
    .reverse(); // oldest -> newest
  if (points.length === 0) return null;
  if (points.length === 1) return { predictedScore: points[0].overallRiskScore };

  // Simple linear regression on index vs score
  const y = points.map((p) => p.overallRiskScore);
  const n = y.length;
  const xs = Array.from({ length: n }, (_, i) => i);
  const meanX = (n - 1) / 2;
  const meanY = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - meanX) * (y[i] - meanY);
    den += (xs[i] - meanX) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const last = y[n - 1];
  const predictedScore = Math.max(0, Math.min(100, last + slope * 2)); // project two steps forward
  return { predictedScore };
}

export default function ComparisonPanel({ regionResult, historySeries, rankingInfo }) {
  const [mode, setMode] = useState('trueColor'); // trueColor | ndvi | ndwi

  useEffect(() => {
    setMode('trueColor');
  }, [regionResult?.regionId]);

  const beforeImg = useMemo(() => {
    if (!regionResult) return null;
    if (mode === 'ndvi') return regionResult.before.ndviThumbUrl;
    if (mode === 'ndwi') return regionResult.before.ndwiThumbUrl;
    return regionResult.before.trueColorThumbUrl;
  }, [regionResult, mode]);

  const afterImg = useMemo(() => {
    if (!regionResult) return null;
    if (mode === 'ndvi') return regionResult.after.ndviThumbUrl;
    if (mode === 'ndwi') return regionResult.after.ndwiThumbUrl;
    return regionResult.after.trueColorThumbUrl;
  }, [regionResult, mode]);

  const prediction = useMemo(() => {
    const fc = trendForecast(historySeries || []);
    if (!fc) return null;
    const predictedLevel = SCORE_LEVEL(fc.predictedScore);

    const forestRisk = regionResult?.changes?.forestRisk || 'Green';
    const waterRisk = regionResult?.changes?.waterRisk || 'Green';
    const confidence = regionResult?.changes?.confidence;

    let action = 'Continue monitoring.';
    if (predictedLevel === 'Red') {
      action =
        forestRisk === 'Red' && waterRisk === 'Red'
          ? 'High deforestation and water shrinkage risk—prioritize field verification and intervention planning.'
          : forestRisk === 'Red'
            ? 'High deforestation risk—prioritize field checks and mitigation actions (restoration/ground truth).'
            : waterRisk === 'Red'
              ? 'High water shrinkage risk—prioritize lake/ecosystem assessment and mitigation.'
              : 'High risk—prioritize monitoring and mitigation.';
    } else if (predictedLevel === 'Yellow') {
      action = 'Warning trend—schedule additional checks and mitigation planning.';
    }

    if (typeof confidence === 'number' && confidence < 0.5) {
      action = 'Low confidence due to limited valid pixels—prioritize verification before making decisions.';
    }

    return { ...fc, predictedLevel, action };
  }, [historySeries, regionResult]);

  if (!regionResult) {
    return (
      <div className="panel">
        <div className="panelTitle">Region details</div>
        <div className="muted">Run analysis to see before/after images and risk.</div>
      </div>
    );
  }

  const riskColor = {
    Green: '#22c55e',
    Yellow: '#f59e0b',
    Red: '#ef4444',
  }[regionResult.changes.overallRisk];

  const forestRiskColor = {
    Green: '#22c55e',
    Yellow: '#f59e0b',
    Red: '#ef4444',
  }[regionResult.changes.forestRisk];

  const waterRiskColor = {
    Green: '#22c55e',
    Yellow: '#f59e0b',
    Red: '#ef4444',
  }[regionResult.changes.waterRisk];

  const ndviDrop = regionResult.changes.ndviDropPct;
  const ndwiDrop = regionResult.changes.ndwiDropPct;
  const confidence = regionResult.changes.confidence;
  const driver = regionResult.changes.driver;
  const momentumNdviDropPct = regionResult.changes.momentumNdviDropPct;
  const momentumNdwiDropPct = regionResult.changes.momentumNdwiDropPct;

  return (
    <div className="panel">
      <div className="panelTitle" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          {regionResult.regionName}
          <span className="riskBadge" style={{ background: riskColor, marginLeft: '8px' }}>
            {{ Green: '✅ Safe', Yellow: '⚠️ Warning', Red: '🚨 Danger' }[regionResult.changes.overallRisk] || regionResult.changes.overallRisk}
          </span>
        </div>
        <button 
          onClick={async () => {
            try {
              const { api } = await import('../lib/api.js');
              const res = await api.post('/api/report', { 
                generatedAt: new Date().toISOString(), 
                regions: [regionResult] 
              }, { responseType: 'blob' });
              
              const url = window.URL.createObjectURL(new Blob([res.data]));
              const link = document.createElement('a');
              link.href = url;
              link.setAttribute('download', 'EcoGuard_AI_Report.pdf');
              document.body.appendChild(link);
              link.click();
              link.remove();
            } catch (err) {
              alert('Failed to download report.');
            }
          }}
          style={{ padding: '6px 10px', fontSize: '11px', cursor: 'pointer', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px' }}
        >
          📄 Download PDF
        </button>
      </div>

      <div className="tabs">
        <button className={mode === 'trueColor' ? 'tab active' : 'tab'} onClick={() => setMode('trueColor')}>
          True Color
        </button>
        <button className={mode === 'ndvi' ? 'tab active' : 'tab'} onClick={() => setMode('ndvi')}>
          NDVI
        </button>
        <button className={mode === 'ndwi' ? 'tab active' : 'tab'} onClick={() => setMode('ndwi')}>
          NDWI
        </button>
      </div>

      <div className="compareGrid">
        <div className="compareCol">
          <div className="compareLabel">
            Before
            <div className="muted" style={{ fontSize: '11px', fontWeight: 'normal', marginTop: '2px' }}>
              {regionResult.before.startDate} — {regionResult.before.endDate}
            </div>
          </div>
          <SafeImg className="compareImg" src={beforeImg} alt="Before satellite composite" style={{ marginTop: '4px' }} />
          <div className="metricRow">
            <span className="metricKey">NDVI</span>
            <span className="metricVal">{regionResult.before.ndviMean.toFixed(4)}</span>
          </div>
          <div className="metricRow">
            <span className="metricKey">NDWI</span>
            <span className="metricVal">{regionResult.before.ndwiMean.toFixed(4)}</span>
          </div>
        </div>

        <div className="compareCol">
          <div className="compareLabel">
            After
            <div className="muted" style={{ fontSize: '11px', fontWeight: 'normal', marginTop: '2px' }}>
              {regionResult.after.startDate} — {regionResult.after.endDate}
            </div>
          </div>
          <SafeImg className="compareImg" src={afterImg} alt="After satellite composite" style={{ marginTop: '4px' }} />
          <div className="metricRow">
            <span className="metricKey">NDVI</span>
            <span className="metricVal">{regionResult.after.ndviMean.toFixed(4)}</span>
          </div>
          <div className="metricRow">
            <span className="metricKey">NDWI</span>
            <span className="metricVal">{regionResult.after.ndwiMean.toFixed(4)}</span>
          </div>
        </div>
      </div>

      <div className="divider" />

      <div className="riskSummary">
        <div className="summaryItem">
          <div className="summaryTitle">Deforestation</div>
          <div className="summaryValue" style={{ color: forestRiskColor }}>
            {regionResult.changes.forestRisk} ({typeof ndviDrop === 'number' ? `${Math.abs(ndviDrop).toFixed(2)}% NDVI ${ndviDrop >= 0 ? 'drop' : 'increase'}` : '—'})
          </div>
        </div>
        <div className="summaryItem">
          <div className="summaryTitle">Water Shrinkage</div>
          <div className="summaryValue" style={{ color: waterRiskColor }}>
            {regionResult.changes.waterRisk} ({typeof ndwiDrop === 'number' ? `${Math.abs(ndwiDrop).toFixed(2)}% NDWI ${ndwiDrop >= 0 ? 'drop' : 'increase'}` : '—'})
          </div>
        </div>
      </div>

      <div className="summaryItem" style={{ padding: 12 }}>
        <div className="summaryTitle">Hotspot Explanation (AI)</div>
        <div className="summaryValue">{driver || '—'}</div>
        <div className="muted" style={{ marginTop: 6 }}>
          Confidence: {typeof confidence === 'number' ? `${Math.round(confidence * 100)}%` : '—'}
          {typeof confidence === 'number' && confidence < 0.5 ? ' (low confidence; verify before action)' : ''}
        </div>
        {(typeof momentumNdviDropPct === 'number' || typeof momentumNdwiDropPct === 'number') ? (
          <>
            <div className="muted" style={{ marginTop: 8 }}>
              Momentum vs previous window:
              {' '}
              {typeof momentumNdviDropPct === 'number' ? `NDVI ${momentumNdviDropPct.toFixed(2)}%` : null}
              {typeof momentumNdwiDropPct === 'number'
                ? ` | NDWI ${momentumNdwiDropPct.toFixed(2)}%`
                : null}
            </div>
          </>
        ) : null}
      </div>

      <div className="divider" />

      <div className="summaryItem" style={{ padding: 12 }}>
        <div className="summaryTitle">Environmental Health Score</div>
        <div className="summaryValue" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '24px', fontWeight: 'bold' }}>
            {typeof regionResult.changes.environmentalHealthScore === 'number' 
              ? Math.round(regionResult.changes.environmentalHealthScore) 
              : Math.max(0, Math.round(100 - (regionResult.changes.overallRiskScore || 0)))} / 100
          </span>
          {(() => {
            const cat = regionResult.changes.healthCategory;
            const score = typeof regionResult.changes.environmentalHealthScore === 'number'
              ? regionResult.changes.environmentalHealthScore
              : Math.max(0, 100 - (regionResult.changes.overallRiskScore || 0));
            const derivedCat = cat || (score >= 70 ? 'Safe' : score >= 40 ? 'Warning' : 'Critical');
            const catColor = derivedCat === 'Safe' ? '#22c55e' : derivedCat === 'Warning' ? '#f59e0b' : '#ef4444';
            return (
              <span className="riskBadge" style={{ background: catColor }}>
                {derivedCat}
              </span>
            );
          })()}
        </div>
        <div className="muted" style={{ marginTop: 6, fontSize: '11px' }}>
          Calculated by AI based on Forest Health (40%), Water Health (30%), and Risk Factor (30%).
        </div>
      </div>

      <div className="divider" />
      
      <RiskTrendsChart 
        regionId={regionResult.regionId} 
        currentScore={regionResult.changes.overallRiskScore} 
        momentumDrop={momentumNdviDropPct || momentumNdwiDropPct || 0} 
      />

      {rankingInfo ? (
        <div className="summaryItem" style={{ padding: 12 }}>
          <div className="summaryTitle">Region Ranking (bonus)</div>
          <div className="summaryValue">
            #{rankingInfo.rank} of {rankingInfo.total}
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            Ranked by latest overall risk score.
          </div>
        </div>
      ) : null}

      {prediction ? (
        <>
          <div className="divider" />
          <div className="prediction">
            <div className="predictionTitle">Future Risk Trend (Historical regression)</div>
            <div className="predictionLine">
              Predicted level: <b style={{ color: { Green: '#22c55e', Yellow: '#f59e0b', Red: '#ef4444' }[prediction.predictedLevel] }}>{prediction.predictedLevel}</b>
              {' '}({prediction.predictedScore.toFixed(1)} score)
            </div>
            <div className="predictionAction">{prediction.action}</div>
          </div>
        </>
      ) : null}

      {regionResult.ai_predictions ? (
        <>
          <div className="divider" />
          <div className="summaryItem" style={{ padding: 12 }}>
            <div className="summaryTitle" style={{ color: '#2563eb' }}>✨ Advanced AI Analysis</div>
            
            <div style={{ marginTop: 8 }}>
              <b>CNN Land Morph:</b> {regionResult.ai_predictions.land_cover.land_class.toUpperCase()} 
              {' '} <span className="muted">(confidence: {regionResult.ai_predictions.land_cover.classification_confidence})</span>
            </div>
            
            <div style={{ marginTop: 8 }}>
              <b>LSTM 30d Forecast:</b> {regionResult.ai_predictions.lstm_forecast.predicted_risk_30d.toFixed(1)} risk score 
              {' '} <span className="muted">[{regionResult.ai_predictions.lstm_forecast.predicted_trend}]</span>
            </div>
            
            <div style={{ marginTop: 8 }}>
              <b>Anomaly Detection (Isolation Forest):</b> {regionResult.ai_predictions.anomaly.is_anomaly ? <b style={{ color: 'red' }}>DETECTED</b> : 'Normal'}
              {' '} <span className="muted">(score: {regionResult.ai_predictions.anomaly.anomaly_score})</span>
            </div>
          </div>
        </>
      ) : null}
      
      {regionResult.weather_fusion ? (
        <div className="summaryItem" style={{ padding: 12, paddingTop: 0 }}>
          <div className="summaryTitle" style={{ color: '#0ea5e9' }}>☁️ Fused Climatology Data</div>
          <div className="muted" style={{ marginTop: 6 }}>
            Avg Temp: {regionResult.weather_fusion.avg_temp_c}°C | Precip: {regionResult.weather_fusion.total_precipitation_mm}mm | Drought Index: {regionResult.weather_fusion.drought_index}
          </div>
        </div>
      ) : null}
    </div>
  );
}

