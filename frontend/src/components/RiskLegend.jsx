import React from 'react';

const items = [
  { label: 'Safe', color: '#22c55e' },
  { label: 'Warning', color: '#f59e0b' },
  { label: 'Danger', color: '#ef4444' },
];

export default function RiskLegend() {
  return (
    <div className="legend">
      {items.map((it) => (
        <div key={it.label} className="legendItem">
          <span className="legendSwatch" style={{ background: it.color }} />
          <span>{it.label}</span>
        </div>
      ))}
    </div>
  );
}

