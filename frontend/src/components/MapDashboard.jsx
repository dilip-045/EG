import React, { useMemo, useState } from 'react';
import ReactMap, { Source, Layer, Marker, Popup } from 'react-map-gl';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

const RISK_COLORS = {
  Green: '#22c55e',
  Yellow: '#f59e0b',
  Red: '#ef4444',
};

// Heatmap layer styling for Mapbox/Maplibre
const heatmapLayer = {
  id: 'heatmap',
  maxzoom: 14,
  type: 'heatmap',
  paint: {
    // Increase the heatmap weight based on frequency and property intensity
    'heatmap-weight': ['interpolate', ['linear'], ['get', 'intensity'], 0, 0, 1, 1],
    // Increase the heatmap color weight weight by zoom level
    'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 1, 14, 3],
    // Color ramp for heatmap.
    'heatmap-color': [
      'interpolate',
      ['linear'],
      ['heatmap-density'],
      0, 'rgba(33,102,172,0)',
      0.2, '#b2182b',
      0.4, '#d6604d',
      0.6, '#f4a582',
      0.8, '#fddbc7',
      1, '#ef8a62'
    ],
    // Adjust the heatmap radius by zoom level
    'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 2, 14, 40],
    // Transition from heatmap to circle layer by zoom level
    'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 14, 0.5]
  }
};

function GeocodedAreaName({ lat, lng, fallback }) {
  const [name, setName] = useState(fallback);

  React.useEffect(() => {
    if (!lat || !lng) return;
    fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`)
      .then(res => res.json())
      .then(data => {
        if (data && data.address) {
          const area = data.address.city || data.address.town || data.address.village || data.address.county || data.address.state_district;
          if (area) {
            setName(`${area}, ${data.address.state || ''}`.replace(/,\s*$/, ''));
          }
        }
      })
      .catch((e) => console.log('Geocoding failed', e));
  }, [lat, lng]);

  return <div style={{ fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '120px' }}>{name}</div>;
}

export default function MapDashboard({
  regions,
  latestAnalysis,
  selectedRegionId,
  onSelectRegion,
  theme,
}) {
  const selected = useMemo(
    () => regions.find((r) => r.regionId === selectedRegionId) || regions[0],
    [regions, selectedRegionId]
  );

  const analysisByRegionId = useMemo(() => {
    const map = new Map();
    if (!latestAnalysis?.regions) return map;
    for (const r of latestAnalysis.regions) {
      map.set(r.regionId, r);
    }
    return map;
  }, [latestAnalysis]);

  const heatPointsFeatureCollection = useMemo(() => {
    let points = [];
    if (latestAnalysis?.heatPoints?.length) {
      points = latestAnalysis.heatPoints;
    } else if (latestAnalysis?.regions) {
      points = latestAnalysis.regions
        .map((r) => {
          const region = regions.find((x) => x.regionId === r.regionId);
          if (!region?.centroid) return null;
          const intensity = Math.min(1, Math.max(0, (r.changes?.overallRiskScore || 0) / 100));
          return [region.centroid.lat, region.centroid.lng, intensity];
        })
        .filter(Boolean);
    }

    const features = points.map((p) => ({
      type: 'Feature',
      properties: { intensity: p[2] },
      geometry: { type: 'Point', coordinates: [p[1], p[0]] }, // Lng, Lat
    }));

    return { type: 'FeatureCollection', features };
  }, [latestAnalysis, regions]);

  const zonePolygonsFeatureCollection = useMemo(() => {
    const features = regions.map((region) => {
      const a = analysisByRegionId.get(region.regionId);
      const risk = a?.changes?.overallRisk || 'Green';
      const color = RISK_COLORS[risk] || RISK_COLORS.Green;
      const isSelected = region.regionId === selectedRegionId;

      if (!region.geometry || !region.geometry.coordinates) return null;

      return {
        type: 'Feature',
        properties: {
          regionId: region.regionId,
          color: color,
          fillOpacity: isSelected ? 0.45 : 0.15,
          lineWidth: isSelected ? 3 : 2,
          lineColor: isSelected ? '#111827' : color,
        },
        geometry: {
          type: region.geometry.type || 'Polygon',
          coordinates: region.geometry.coordinates
        }
      };
    }).filter(Boolean);

    return { type: 'FeatureCollection', features };
  }, [regions, analysisByRegionId, selectedRegionId]);

  const mapStyleUrl = theme === 'dark'
    ? 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
    : 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

  const [viewState, setViewState] = useState({
    longitude: selected?.centroid?.lng || 77.7,
    latitude: selected?.centroid?.lat || 12.97,
    zoom: 9
  });

  React.useEffect(() => {
    if (selected?.centroid) {
      setViewState({
        longitude: selected.centroid.lng,
        latitude: selected.centroid.lat,
        zoom: 12
      });
    }
  }, [selected?.centroid?.lat, selected?.centroid?.lng]);

  return (
    <div className="mapWrap" style={{ height: '520px', width: '100%', position: 'relative' }}>
      <ReactMap
        {...viewState}
        onMove={evt => setViewState(evt.viewState)}
        mapLib={maplibregl}
        mapStyle={mapStyleUrl}
        dragRotate={false}
      >
        {heatPointsFeatureCollection.features.length > 0 && (
          <Source type="geojson" data={heatPointsFeatureCollection}>
            <Layer {...heatmapLayer} />
          </Source>
        )}

        {zonePolygonsFeatureCollection.features.length > 0 && (
          <Source id="zone-polygons" type="geojson" data={zonePolygonsFeatureCollection}>
            <Layer
              id="zone-polygons-fill"
              type="fill"
              paint={{
                'fill-color': ['get', 'color'],
                'fill-opacity': ['get', 'fillOpacity'],
              }}
            />
            <Layer
              id="zone-polygons-line"
              type="line"
              paint={{
                'line-color': ['get', 'lineColor'],
                'line-width': ['get', 'lineWidth'],
              }}
            />
          </Source>
        )}

        {regions.map((region) => {
          const a = analysisByRegionId.get(region.regionId);
          const risk = a?.changes?.overallRisk || 'Green';
          const color = RISK_COLORS[risk] || RISK_COLORS.Green;
          const isSelected = region.regionId === selectedRegionId;

          return (
            <React.Fragment key={region.regionId}>
              <Marker 
                longitude={region.centroid.lng} 
                latitude={region.centroid.lat}
                onClick={(e) => {
                  e.originalEvent.stopPropagation();
                  onSelectRegion(region.regionId);
                }}
                anchor="center"
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pointerEvents: 'none' }}>
                  <div style={{
                    width: '30px',
                    height: '30px',
                    backgroundColor: color,
                    borderRadius: '50%',
                    opacity: isSelected ? 1 : 0.8,
                    border: isSelected ? '3px solid #111' : '2px solid white',
                    pointerEvents: 'auto',
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    fontSize: '14px'
                  }}>
                    {risk === 'Red' ? '🚨' : risk === 'Yellow' ? '⚠️' : '✅'}
                  </div>
                  <div style={{
                    marginTop: '4px',
                    padding: '4px 8px',
                    background: 'rgba(255,255,255,0.95)',
                    borderRadius: '4px',
                    fontSize: '10px',
                    fontWeight: 'bold',
                    boxShadow: '0 1px 4px rgba(0,0,0,0.4)',
                    color: '#111',
                    pointerEvents: 'auto',
                    whiteSpace: 'nowrap',
                    textAlign: 'center'
                  }}>
                    <GeocodedAreaName lat={region.centroid.lat} lng={region.centroid.lng} fallback={region.regionName || 'Zone'} />
                    <div style={{ fontSize: '9px', color: '#666', marginTop: '2px', fontWeight: 'normal' }}>
                      {parseFloat(region.centroid.lat).toFixed(4)}, {parseFloat(region.centroid.lng).toFixed(4)}
                    </div>
                  </div>
                </div>
              </Marker>

              {isSelected && (() => {
                const statusMap = {
                  Green: '✅ Safe',
                  Yellow: '⚠️ Warning',
                  Red: '🚨 Danger'
                };
                return (
                  <Popup
                    longitude={region.centroid.lng}
                    latitude={region.centroid.lat}
                    anchor="bottom"
                    offset={20}
                    onClose={() => {}}
                    closeButton={false}
                  >
                    <GeocodedAreaName lat={region.centroid.lat} lng={region.centroid.lng} fallback={region.regionName || 'Zone'} />
                    <div style={{ fontWeight: 'bold', color: color, margin: '4px 0' }}>
                      Status: {statusMap[risk] || risk}
                    </div>
                    <div style={{ fontSize: '11px', color: '#555' }}>
                      Lat: {parseFloat(region.centroid.lat).toFixed(4)}<br/>
                      Lng: {parseFloat(region.centroid.lng).toFixed(4)}
                    </div>
                  </Popup>
                );
              })()}
            </React.Fragment>
          );
        })}
      </ReactMap>
    </div>
  );
}
