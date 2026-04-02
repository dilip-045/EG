import React, { useEffect, useMemo, useState } from 'react';
import io from 'socket.io-client';

import { api, backendUrl } from './lib/api.js';
import MapDashboard from './components/MapDashboard.jsx';
import ComparisonPanel from './components/ComparisonPanel.jsx';
import AlertTimeline from './components/AlertTimeline.jsx';
import RunAnalysisButton from './components/RunAnalysisButton.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';
import RiskLegend from './components/RiskLegend.jsx';
import CitizenReportPanel from './components/CitizenReportPanel.jsx';

const THEME_KEY = 'ecowatch_theme';

function getInitialTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const [regions, setRegions] = useState([]);
  const [latestAnalysis, setLatestAnalysis] = useState(null);
  const [selectedRegionId, setSelectedRegionId] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [historySeries, setHistorySeries] = useState([]);
  const [loadingLatest, setLoadingLatest] = useState(false);

  const selectedRegionResult = useMemo(() => {
    if (!latestAnalysis?.regions) return null;
    return latestAnalysis.regions.find((r) => r.regionId === selectedRegionId) || null;
  }, [latestAnalysis, selectedRegionId]);

  const rankingInfo = useMemo(() => {
    if (!latestAnalysis?.regions || !selectedRegionId) return null;
    const sorted = [...latestAnalysis.regions].sort(
      (a, b) => (b.changes.overallRiskScore || 0) - (a.changes.overallRiskScore || 0),
    );
    const idx = sorted.findIndex((r) => r.regionId === selectedRegionId);
    if (idx < 0) return null;
    return { rank: idx + 1, total: sorted.length };
  }, [latestAnalysis, selectedRegionId]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  async function loadLatest() {
    setLoadingLatest(true);
    try {
      const res = await api.get('/api/analysis/runs/latest?mode=karnataka');
      setLatestAnalysis(res.data);
      const nextRegions = res.data.regions || [];
      setRegions(nextRegions);
      if (nextRegions.length === 0) {
        setSelectedRegionId(null);
      } else if (!selectedRegionId || !nextRegions.some((r) => r.regionId === selectedRegionId)) {
        setSelectedRegionId(nextRegions[0].regionId);
      }
    } finally {
      setLoadingLatest(false);
    }
  }

  async function loadAlerts() {
    const res = await api.get('/api/alerts?limit=25');
    setAlerts(res.data.alerts || []);
  }

  async function loadHistory() {
    const res = await api.get('/api/analysis/runs/history?mode=karnataka&limit=12');
    setHistorySeries(res.data.series || []);
  }

  useEffect(() => {
    loadLatest().catch(console.error);
    loadAlerts().catch(console.error);
    loadHistory().catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const socket = io(backendUrl, { transports: ['websocket'] });

    socket.on('connect', () => {
      // console.log('socket connected');
    });

    socket.on('alerts:new', (a) => {
      setAlerts((prev) => [a, ...prev].slice(0, 50));
    });

    socket.on('analysis:completed', async () => {
      // refresh map + details with latest thumbnails and risk
      try {
        await loadLatest();
      } catch (err) {
        console.error(err);
      }
    });

    return () => socket.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <img src="/ecoguard.png" alt="EcoGuard Logo" style={{ height: '40px', objectFit: 'contain' }} />
          <div>
            <div className="brandTitle">EcoGuard.Ai</div>
            <div className="brandSubtitle">Deforestation + Water Change Monitoring</div>
          </div>
        </div>
        <div className="topbarRight">
          <button
            onClick={async () => {
              try {
                const res = await api.get('/api/reports/summary?type=Weekly', { responseType: 'blob' });
                const url = window.URL.createObjectURL(new Blob([res.data]));
                const link = document.createElement('a');
                link.href = url;
                link.setAttribute('download', 'EcoGuard_Weekly_Report.pdf');
                document.body.appendChild(link);
                link.click();
                link.remove();
              } catch(err) {
                alert('Failed to generate weekly report.');
              }
            }}
            style={{ padding: '6px 12px', fontSize: '13px', cursor: 'pointer', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', marginRight: '8px' }}
          >
            📊 Weekly Report
          </button>
          <button
            onClick={async () => {
              try {
                const res = await api.get('/api/reports/summary?type=Monthly', { responseType: 'blob' });
                const url = window.URL.createObjectURL(new Blob([res.data]));
                const link = document.createElement('a');
                link.href = url;
                link.setAttribute('download', 'EcoGuard_Monthly_Report.pdf');
                document.body.appendChild(link);
                link.click();
                link.remove();
              } catch(err) {
                alert('Failed to generate monthly report.');
              }
            }}
            style={{ padding: '6px 12px', fontSize: '13px', cursor: 'pointer', backgroundColor: '#10b981', color: 'white', border: 'none', borderRadius: '4px', marginRight: '16px' }}
          >
            📊 Monthly Report
          </button>
          <RiskLegend />
          <ThemeToggle theme={theme} onChange={setTheme} />
        </div>
      </header>

      <main className="grid">
        <section className="left">
          <div className="controlsRow">
            <RunAnalysisButton
              onStarted={() => {
                return loadLatest().catch(console.error);
              }}
            />
            {loadingLatest ? <div className="muted">Refreshing latest analysis…</div> : null}
          </div>

          <MapDashboard
            regions={regions}
            latestAnalysis={latestAnalysis}
            selectedRegionId={selectedRegionId}
            onSelectRegion={setSelectedRegionId}
            theme={theme}
          />
        </section>

        <section className="right">
          <ComparisonPanel regionResult={selectedRegionResult} historySeries={historySeries} rankingInfo={rankingInfo} />
          <AlertTimeline alerts={alerts} />
        </section>
      </main>

      <CitizenReportPanel />
    </div>
  );
}

