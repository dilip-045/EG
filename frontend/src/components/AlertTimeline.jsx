import React from 'react';

const riskColor = {
  // Legacy levels
  Green: '#22c55e',
  Yellow: '#f59e0b',
  Red: '#ef4444',
  // New enterprise levels
  LOW: '#22c55e',
  MEDIUM: '#f59e0b',
  HIGH: '#ef4444',
  CRITICAL: '#dc2626',
};

const levelIcon = {
  LOW: '✅',
  MEDIUM: '⚠️',
  HIGH: '🚨',
  CRITICAL: '🔥',
  // Legacy fallbacks
  Green: '✅',
  Yellow: '⚠️',
  Red: '🚨',
};

function typeLabel(t) {
  if (t === 'FOREST_LOSS') return 'Deforestation';
  if (t === 'WATER_SHRINKAGE') return 'Water Body Shrinkage';
  return t;
}

export default function AlertTimeline({ alerts }) {
  return (
    <div className="panel">
      <div className="panelTitle">Alert Timeline</div>
      {alerts.length === 0 ? (
        <div className="muted">No alerts yet.</div>
      ) : (
        <div className="timeline">
          {alerts.map((a) => (
            <div key={a.alertId} className="timelineItem">
              <div className="timelineTop">
                <span className="pill" style={{ background: riskColor[a.level] || '#64748b' }}>
                  {levelIcon[a.level] || ''} {a.level}
                </span>
                <span className="timelineType">{typeLabel(a.type)}</span>
              </div>
              <div className="timelineMsg">
                <b>{a.regionName}</b> - {a.message}
              </div>
              <div className="timelineTime">
                {a.createdAt ? new Date(a.createdAt).toLocaleString() : '—'}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

