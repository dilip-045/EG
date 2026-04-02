import React, { useEffect, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import { api } from '../lib/api.js';

export default function RiskTrendsChart({ regionId, currentScore, momentumDrop }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!regionId) return;
    
    let isMounted = true;
    setLoading(true);

    const t0 = Math.max(0, Math.min(100, currentScore || 0));
    const md = Math.abs(momentumDrop || 0);
    const t_minus_1 = Math.max(0, Math.min(100, t0 - (md * 1.5)));
    const t_minus_2 = Math.max(0, Math.min(100, t_minus_1 - (md * 1.0)));

    setError(null);

    api.post('/api/predict-risk', {
      regionId,
      currentScore: t0,
      momentumDrop: momentumDrop || 0,
      history: []
    })
    .then(res => {
      if (!isMounted) return;

      setAiAnalysis(res.data);

      const forecast = res.data?.forecast?.predicted_risk_30d || t0;

      const chartData = [
        { name: 'Last Month', risk: Math.round(t_minus_2) },
        { name: '2 Weeks Ago', risk: Math.round(t_minus_1) },
        { name: 'Current', risk: Math.round(t0) },
        { name: '30d Forecast (AI)', risk: Math.round(forecast) }
      ];

      setData(chartData);
      setLoading(false);
    })
    .catch(() => {
      if (!isMounted) return;
      setData(null);
      setLoading(false);
      setError('Real-time AI forecast is currently unavailable for this region.');
    });

    return () => { isMounted = false; };
  }, [regionId, currentScore, momentumDrop]);

  if (!regionId) return null;
  if (loading) return <div className="muted" style={{ padding: 12 }}>Loading AI predictions...</div>;
  if (error) return <div className="muted" style={{ padding: 12 }}>{error}</div>;
  if (!data) return null;

  return (
    <div style={{ padding: 12, marginTop: 12, background: 'rgba(255,255,255,0.02)', borderRadius: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h4 style={{ margin: 0, fontSize: '13px', color: '#888' }}>Risk Score Trend & Forecast</h4>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {aiAnalysis?.anomaly?.is_anomaly && (
            <span style={{ fontSize: '11px', background: '#ef4444', color: '#fff', padding: '2px 6px', borderRadius: 4 }}>
              ⚠️ Anomaly Detected
            </span>
          )}
        </div>
      </div>

      <div style={{ height: 180, width: '100%', marginLeft: '-20px' }}>
        <ResponsiveContainer>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.1} />
            <XAxis dataKey="name" stroke="#888" fontSize={11} />
            <YAxis stroke="#888" fontSize={11} domain={[0, 100]} />
            <Tooltip contentStyle={{ background: '#222', border: '1px solid #444', borderRadius: '4px', color: '#fff' }} />
            <Line 
              type="monotone" 
              dataKey="risk" 
              stroke="#eab308" 
              strokeWidth={3}
              activeDot={{ r: 6 }} 
              dot={(props) => {
                const isForecast = props.payload.name.includes('Forecast');
                return <circle cx={props.cx} cy={props.cy} r={4} fill={isForecast ? '#ec4899' : '#eab308'} />;
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div style={{ marginTop: 12, fontSize: '11px', color: '#888', display: 'flex', justifyContent: 'space-between' }}>
        <span>Prediction: <strong style={{ color: '#fff' }}>{aiAnalysis?.forecast?.predicted_trend || 'Unknown'}</strong></span>
        <span>Algorithm: IsolationForest + Sklearn LinReg</span>
      </div>
    </div>
  );
}
