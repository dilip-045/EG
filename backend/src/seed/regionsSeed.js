const Region = require('../models/Region');

function rectPolygon(minLat, minLng, maxLat, maxLng) {
  // Earth Engine expects [lng, lat]
  return {
    type: 'Polygon',
    coordinates: [
      [
        [minLng, minLat],
        [maxLng, minLat],
        [maxLng, maxLat],
        [minLng, maxLat],
        [minLng, minLat],
      ],
    ],
  };
}

async function seedRegionsIfEmpty() {
  const count = await Region.countDocuments();
  if (count > 0) return;

  const regions = [
    {
      regionId: 'bellandur_lake',
      name: 'Bellandur Lake',
      category: 'water',
      centroid: { lat: 12.95, lng: 77.7 },
      geometry: rectPolygon(12.915, 77.63, 12.995, 77.75),
    },
    {
      regionId: 'varthur_lake',
      name: 'Varthur Lake',
      category: 'water',
      centroid: { lat: 12.97, lng: 77.8 },
      geometry: rectPolygon(12.93, 77.76, 13.0, 77.86),
    },
    {
      regionId: 'hebbal_lake',
      name: 'Hebbal Lake',
      category: 'water',
      centroid: { lat: 13.05, lng: 77.62 },
      geometry: rectPolygon(13.02, 77.59, 13.08, 77.65),
    },
    {
      regionId: 'karnataka_forest_zone_kolar',
      name: 'Kolar-Chikkaballapur Forest Zone',
      category: 'forest',
      centroid: { lat: 13.33, lng: 78.2 },
      geometry: rectPolygon(13.05, 78.0, 13.65, 78.6),
    },
  ];

  await Region.insertMany(regions);
}

module.exports = { seedRegionsIfEmpty };

