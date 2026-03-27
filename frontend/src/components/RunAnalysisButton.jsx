import React, { useState } from 'react';
import { api } from '../lib/api.js';

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

export default function RunAnalysisButton({ onStarted }) {
  const [loading, setLoading] = useState(false);

  const runNow = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const endAfter = new Date(Date.now() - 24 * 60 * 60 * 1000); // yesterday
      const startAfter = new Date(endAfter.getTime() - 30 * 24 * 60 * 60 * 1000);
      const endBefore = new Date(startAfter.getTime());
      const startBefore = new Date(endBefore.getTime() - 30 * 24 * 60 * 60 * 1000);

      const payload = {
        mode: 'karnataka',
        gridSampleScaleM: 5000,
        maxHeatPoints: 600,
        topK: 3,
        before: { startDate: formatDate(startBefore), endDate: formatDate(endBefore) },
        after: { startDate: formatDate(startAfter), endDate: formatDate(endAfter) },
      };

      onStarted?.();
      await api.post('/api/analysis/runs', payload);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button className="btn primary" onClick={runNow} disabled={loading}>
      {loading ? 'Running Analysis...' : 'Run Analysis Now'}
    </button>
  );
}

