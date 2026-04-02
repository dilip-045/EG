import React, { useEffect, useRef, useMemo, useState, useCallback } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { backendUrl } from '../lib/api.js';

const RISK_COLORS = {
  Green: '#22c55e',
  Yellow: '#f59e0b',
  Red: '#ef4444',
};

const STATUS_LABELS = {
  Green: '✅ Safe',
  Yellow: '⚠️ Warning',
  Red: '🚨 Danger',
};

export default function MapDashboard({
  regions,
  latestAnalysis,
  selectedRegionId,
  onSelectRegion,
  theme,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);
  const popupRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);

  const selected = useMemo(
    () => regions.find((r) => r.regionId === selectedRegionId) || regions[0],
    [regions, selectedRegionId]
  );

  const analysisByRegionId = useMemo(() => {
    const m = new Map();
    if (!latestAnalysis?.regions) return m;
    for (const r of latestAnalysis.regions) {
      m.set(r.regionId, r);
    }
    return m;
  }, [latestAnalysis]);

  const getStyleUrl = useCallback((t) => {
    return t === 'dark'
      ? 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
      : 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
  }, []);

  // Initialize map
  useEffect(() => {
    if (mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getStyleUrl(theme),
      center: [76.0, 14.5],  // Karnataka state center
      zoom: 6.5,  // Show all Karnataka districts
      dragRotate: false,
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    mapRef.current = map;

    map.on('load', () => {
      setMapReady(true);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pan to selected region
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selected?.centroid) return;
    map.flyTo({
      center: [selected.centroid.lng, selected.centroid.lat],
      zoom: 9,  // District-level zoom
      duration: 1200,
    });
  }, [selected?.centroid?.lat, selected?.centroid?.lng, mapReady]);

  // Update map style when theme changes
  const [styleVersion, setStyleVersion] = useState(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const newStyle = getStyleUrl(theme);
    map.setStyle(newStyle);
    const onStyleLoad = () => setStyleVersion((v) => v + 1);
    map.once('style.load', onStyleLoad);
    return () => map.off('style.load', onStyleLoad);
  }, [theme, mapReady, getStyleUrl]);

  // Draw zone polygons + markers whenever data changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clean up old markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }

    // Remove old polygon source/layers safely
    try {
      if (map.getLayer('zone-fill')) map.removeLayer('zone-fill');
      if (map.getLayer('zone-line')) map.removeLayer('zone-line');
      if (map.getSource('zone-polygons')) map.removeSource('zone-polygons');
    } catch (e) { /* ignore */ }

    // Build GeoJSON FeatureCollection for polygons
    const features = regions
      .map((region) => {
        if (!region.geometry || !region.geometry.coordinates) return null;
        const a = analysisByRegionId.get(region.regionId);
        const risk = a?.changes?.overallRisk || 'Green';
        const color = RISK_COLORS[risk] || RISK_COLORS.Green;
        const isSelected = region.regionId === selectedRegionId;

        return {
          type: 'Feature',
          properties: {
            color,
            fillOpacity: isSelected ? 0.45 : 0.2,
            lineColor: isSelected ? '#111827' : color,
            lineWidth: isSelected ? 3 : 2,
          },
          geometry: {
            type: region.geometry.type || 'Polygon',
            coordinates: region.geometry.coordinates,
          },
        };
      })
      .filter(Boolean);

    if (features.length > 0) {
      try {
        map.addSource('zone-polygons', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features },
        });

        map.addLayer({
          id: 'zone-fill',
          type: 'fill',
          source: 'zone-polygons',
          paint: {
            'fill-color': ['get', 'color'],
            'fill-opacity': ['get', 'fillOpacity'],
          },
        });

        map.addLayer({
          id: 'zone-line',
          type: 'line',
          source: 'zone-polygons',
          paint: {
            'line-color': ['get', 'lineColor'],
            'line-width': ['get', 'lineWidth'],
          },
        });
      } catch (e) {
        console.warn('Zone polygon layer error:', e);
      }
    }

    // Add markers for each region
    regions.forEach((region, idx) => {
      if (!region.centroid) return;
      const a = analysisByRegionId.get(region.regionId);
      const risk = a?.changes?.overallRisk || 'Green';
      const color = RISK_COLORS[risk] || RISK_COLORS.Green;
      const statusLabel = STATUS_LABELS[risk] || risk;
      const isSelected = region.regionId === selectedRegionId;
      const lat = parseFloat(region.centroid.lat).toFixed(4);
      const lng = parseFloat(region.centroid.lng).toFixed(4);

      // Build marker HTML
      const el = document.createElement('div');
      el.style.cssText = 'display:flex;flex-direction:column;align-items:center;cursor:pointer;';
      el.innerHTML = `
        <div style="
          width:32px;height:32px;border-radius:50%;
          background:${color};
          border:${isSelected ? '3px solid #111' : '2px solid white'};
          box-shadow:0 2px 8px rgba(0,0,0,0.4);
          display:flex;justify-content:center;align-items:center;
          font-size:15px;
        ">${risk === 'Red' ? '🚨' : risk === 'Yellow' ? '⚠️' : '✅'}</div>
        <div style="
          margin-top:4px;padding:3px 7px;
          background:rgba(255,255,255,0.95);border-radius:4px;
          font-size:10px;font-weight:bold;color:#111;
          box-shadow:0 1px 4px rgba(0,0,0,0.3);
          text-align:center;white-space:nowrap;
        ">
          <div class="marker-name-${idx}">${region.regionName || 'Zone'}</div>
          <div style="font-size:9px;color:#666;margin-top:1px;font-weight:normal;">${lat}, ${lng}</div>
        </div>
      `;

      el.addEventListener('click', () => onSelectRegion(region.regionId));

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([region.centroid.lng, region.centroid.lat])
        .addTo(map);

      markersRef.current.push(marker);

      // Show popup for selected region
      let popup = null;
      if (isSelected) {
        popup = new maplibregl.Popup({
          closeButton: false,
          closeOnClick: false,
          offset: 25,
          anchor: 'bottom',
        })
          .setLngLat([region.centroid.lng, region.centroid.lat])
          .setHTML(`
            <div style="font-weight:bold;color:#111;" class="popup-name-${idx}">${region.regionName || 'Zone'}</div>
            <div style="font-weight:bold;color:${color};margin:4px 0;">Status: ${statusLabel}</div>
            <div style="font-size:11px;color:#555;">Lat: ${lat}<br/>Lng: ${lng}</div>
          `)
          .addTo(map);
        popupRef.current = popup;
      }

      // Reverse geocode to get the real city/village + district name
      setTimeout(() => {
        fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${region.centroid.lat}&lon=${region.centroid.lng}&addressdetails=1`)
          .then(res => res.json())
          .then(data => {
            if (data && data.address) {
              const city = data.address.village || data.address.town || data.address.city || data.address.suburb || data.address.hamlet || '';
              const district = data.address.state_district || data.address.county || '';
              const state = data.address.state || '';
              
              // Build: "City, District Dist." or "District, State"
              const parts = [];
              if (city) parts.push(city);
              if (district) parts.push(district + ' Dist.');
              if (parts.length === 0 && state) parts.push(state);
              if (parts.length === 0) parts.push(region.regionName || 'Zone');
              
              const realName = parts.join(', ');

              // Update marker label
              const markerLabel = el.querySelector(`.marker-name-${idx}`);
              if (markerLabel) markerLabel.textContent = realName;

              // Update popup if exists
              if (popup) {
                const popupLabel = document.querySelector(`.popup-name-${idx}`);
                if (popupLabel) popupLabel.textContent = realName;
              }
            }
          })
          .catch(() => { /* geocoding failed, keep fallback name */ });
      }, idx * 2000); // stagger requests to avoid rate limiting (30 districts)
    });
  }, [regions, analysisByRegionId, selectedRegionId, onSelectRegion, mapReady, styleVersion]);

  const [showProtectedZones, setShowProtectedZones] = useState(true);
  const [protectedZonesData, setProtectedZonesData] = useState(null);

  // Fetch protected zones
  useEffect(() => {
    fetch(`${backendUrl}/api/zones/protected`)
      .then((res) => res.json())
      .then((data) => setProtectedZonesData(data))
      .catch((err) => console.error('Failed to load protected zones:', err));
  }, []);

  // Use a separate effect to update just the protected zones layer visually
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !protectedZonesData) return;

    const sourceId = 'protected-zones-source';
    const fillLayerId = 'protected-zones-fill';
    const lineLayerId = 'protected-zones-line';
    const labelLayerId = 'protected-zones-label';

    if (!showProtectedZones) {
      if (map.getLayer(fillLayerId)) map.setLayoutProperty(fillLayerId, 'visibility', 'none');
      if (map.getLayer(lineLayerId)) map.setLayoutProperty(lineLayerId, 'visibility', 'none');
      if (map.getLayer(labelLayerId)) map.setLayoutProperty(labelLayerId, 'visibility', 'none');
      return;
    }

    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: 'geojson',
        data: protectedZonesData,
      });

      map.addLayer({
        id: fillLayerId,
        type: 'fill',
        source: sourceId,
        paint: {
          'fill-color': '#10b981', // green
          'fill-opacity': 0.15,
        },
      });

      map.addLayer({
        id: lineLayerId,
        type: 'line',
        source: sourceId,
        paint: {
          'line-color': '#059669',
          'line-width': 2,
          'line-dasharray': [2, 2], // dashed boundary
        },
      });

      map.addLayer({
        id: labelLayerId,
        type: 'symbol',
        source: sourceId,
        layout: {
          'text-field': ['get', 'name'],
          'text-size': 11,
          'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
          'text-allow-overlap': false,
          'text-padding': 2,
        },
        paint: {
          'text-color': '#065f46',
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.25,
        },
      });
    } else {
      map.getSource(sourceId).setData(protectedZonesData);
      if (map.getLayer(fillLayerId)) map.setLayoutProperty(fillLayerId, 'visibility', 'visible');
      if (map.getLayer(lineLayerId)) map.setLayoutProperty(lineLayerId, 'visibility', 'visible');
      if (map.getLayer(labelLayerId)) map.setLayoutProperty(labelLayerId, 'visibility', 'visible');
    }
  }, [mapReady, protectedZonesData, showProtectedZones, styleVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const layerId = 'protected-zones-fill';

    const onZoneClick = (e) => {
      const f = e?.features?.[0];
      if (!f) return;
      const name = f?.properties?.name || 'Unnamed Area';
      const type = f?.properties?.type || 'RESERVED_FOREST';
      const coordinates = e.lngLat;

      new maplibregl.Popup({ closeButton: true, closeOnClick: true })
        .setLngLat(coordinates)
        .setHTML(
          `<div style="font-size:12px;"><div style="font-weight:700;">${name}</div><div style="color:#4b5563;margin-top:4px;">Type: ${type}</div></div>`
        )
        .addTo(map);
    };

    const onEnter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };

    const onLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    if (map.getLayer(layerId)) {
      map.on('click', layerId, onZoneClick);
      map.on('mouseenter', layerId, onEnter);
      map.on('mouseleave', layerId, onLeave);
    }

    return () => {
      if (!map) return;
      if (map.getLayer(layerId)) {
        map.off('click', layerId, onZoneClick);
        map.off('mouseenter', layerId, onEnter);
        map.off('mouseleave', layerId, onLeave);
      }
      map.getCanvas().style.cursor = '';
    };
  }, [mapReady, protectedZonesData, styleVersion]);

  // ──── Citizen Reports Layer ────
  const [showCitizenReports, setShowCitizenReports] = useState(true);
  const [citizenReportsData, setCitizenReportsData] = useState(null);
  const citizenMarkersRef = useRef([]);

  useEffect(() => {
    fetch(`${backendUrl}/api/citizen-reports/geojson`)
      .then((res) => res.json())
      .then((data) => setCitizenReportsData(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Clear old citizen markers
    citizenMarkersRef.current.forEach(m => m.remove());
    citizenMarkersRef.current = [];

    if (!showCitizenReports || !citizenReportsData?.features?.length) return;

    const catEmoji = {
      DEFORESTATION: '🌲',
      WATER_POLLUTION: '💧',
      ILLEGAL_MINING: '⛏️',
      WILDLIFE_THREAT: '🐾',
      OTHER: '📋'
    };

    citizenReportsData.features.forEach((f) => {
      const [lng, lat] = f.geometry.coordinates;
      const props = f.properties;
      const emoji = catEmoji[props.category] || '📋';
      const statusColor = props.status === 'VERIFIED' ? '#22c55e' : props.status === 'REJECTED' ? '#ef4444' : '#f59e0b';

      const el = document.createElement('div');
      el.style.cssText = 'cursor:pointer;text-align:center;';
      el.innerHTML = `
        <div style="
          width:28px;height:28px;border-radius:50%;
          background:${statusColor};
          border:2px solid white;
          box-shadow:0 2px 6px rgba(0,0,0,0.3);
          display:flex;justify-content:center;align-items:center;
          font-size:14px;
        ">${emoji}</div>
      `;

      const popup = new maplibregl.Popup({ offset: 20 }).setHTML(`
        <div style="max-width:200px;font-size:12px;color:#111;">
          <strong>${props.category}</strong><br/>
          <span>${props.description?.substring(0, 80)}...</span><br/>
          <span style="color:${statusColor};font-weight:bold;">Status: ${props.status}</span><br/>
          <span style="color:#888;font-size:10px;">By: ${props.reporterName} • ${new Date(props.createdAt).toLocaleDateString()}</span>
        </div>
      `);

      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([lng, lat])
        .setPopup(popup)
        .addTo(map);

      citizenMarkersRef.current.push(marker);
    });
  }, [mapReady, citizenReportsData, showCitizenReports, styleVersion]);

  return (
    <div className="mapWrap" style={{ height: '520px', width: '100%', position: 'relative' }}>
      <div ref={mapContainerRef} style={{ height: '100%', width: '100%' }} />
      <div style={{
        position: 'absolute',
        top: '10px',
        left: '10px',
        background: 'rgba(255, 255, 255, 0.95)',
        padding: '8px 12px',
        borderRadius: '8px',
        boxShadow: '0 2px 10px rgba(0,0,0,0.1)',
        zIndex: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        fontSize: '13px',
        fontWeight: 'bold',
        color: '#111'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <input 
            type="checkbox" 
            id="toggleZones"
            checked={showProtectedZones}
            onChange={(e) => setShowProtectedZones(e.target.checked)}
            style={{ cursor: 'pointer' }}
          />
          <label htmlFor="toggleZones" style={{ cursor: 'pointer' }}>Protected Zones 🛡️</label>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <input 
            type="checkbox" 
            id="toggleCitizenReports"
            checked={showCitizenReports}
            onChange={(e) => setShowCitizenReports(e.target.checked)}
            style={{ cursor: 'pointer' }}
          />
          <label htmlFor="toggleCitizenReports" style={{ cursor: 'pointer' }}>Citizen Reports 🚨</label>
        </div>
      </div>
    </div>
  );
}

