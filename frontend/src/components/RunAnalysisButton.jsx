import React, { useState, useEffect, useRef } from 'react';
import { api } from '../lib/api.js';

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

export default function RunAnalysisButton({ onStarted }) {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const autoRunDone = useRef(false);

  const pollLatestForCompletion = async (attempts = 30, delayMs = 10000) => {
    for (let i = 0; i < attempts; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      try {
        await onStarted?.();
        setStatus('Latest analysis refreshed.');
        return;
      } catch (_) {
        // keep polling
      }
    }
    setStatus('Analysis is still running. Please refresh after a few minutes.');
  };

  const runNow = async () => {
    if (loading) return;
    setLoading(true);
    setStatus('Starting Karnataka analysis...');
    try {
      // Run full Karnataka analysis with production-scale inputs.
      const today = new Date();
      const oneMonthAgo = new Date(today);
      oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
      const twoMonthsAgo = new Date(today);
      twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

      const payload = {
        mode: 'karnataka',
        gridSampleScaleM: 10000,
        maxHeatPoints: 0,
        topK: 0,
        before: { startDate: formatDate(twoMonthsAgo), endDate: formatDate(oneMonthAgo) },
        after: { startDate: formatDate(oneMonthAgo), endDate: formatDate(today) },
      };

      await onStarted?.();
      await api.post('/api/analysis/runs', payload, { timeout: 30000 });
      setStatus('Analysis completed and loaded.');
      await onStarted?.();
    } catch (err) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('timeout')) {
        setStatus('Analysis started. Processing is taking longer; refreshing automatically...');
        await pollLatestForCompletion();
      } else {
        setStatus('Failed to start analysis. Please check services and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!autoRunDone.current) {
      autoRunDone.current = true;
      runNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <button className="btn primary" onClick={runNow} disabled={loading}>
        {loading ? 'Running Analysis...' : 'Run Analysis Now'}
      </button>
      {status ? <div className="muted" style={{ fontSize: '12px' }}>{status}</div> : null}
    </div>
  );
}

