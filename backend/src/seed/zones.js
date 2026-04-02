require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const mongoose = require('mongoose');
const axios = require('axios');
const osmtogeojson = require('osmtogeojson');
const ProtectedZone = require('../models/ProtectedZone');

const DB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/ecoguard';

async function seedZones() {
  try {
    await mongoose.connect(DB_URI);
    console.log('Connected to MongoDB. Seeding Protected Zones from OpenStreetMap...');

    // Overpass query for reserve forests in Karnataka
    // Using a limit or bounding box if needed, but this standard query works well for all Karnataka
    const overpassQuery = `
      [out:json][timeout:60];
      area["name"="Karnataka"]["admin_level"="4"]->.searchArea;
      (
        relation["boundary"="protected_area"]["protect_class"](area.searchArea);
        relation["leisure"="nature_reserve"](area.searchArea);
      );
      out geom;
    `;

    console.log('Fetching data from Overpass API (this may take a minute)...');
    
    // Use a secondary mirror if the primary is busy
    const response = await axios.post(
      'https://overpass.kumi.systems/api/interpreter',
      `data=${encodeURIComponent(overpassQuery)}`,
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 65000 }
    ).catch(err => {
      console.log('Falling back to primary Overpass API...');
      return axios.post(
        'https://overpass-api.de/api/interpreter',
        `data=${encodeURIComponent(overpassQuery)}`,
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 65000 }
      );
    });

    if (typeof response.data === 'string' && response.data.includes('<html')) {
      console.log('Overpass API returned HTML error (server busy). Skipping seed.');
      return;
    }

    const geojsonData = osmtogeojson(response.data);

    if (!geojsonData || !geojsonData.features || geojsonData.features.length === 0) {
      console.log('No reserve forests found or Overpass API failed.');
      return;
    }

    console.log(`Found ${geojsonData.features.length} protected zones from OSM. Saving to DB...`);

    // Clear existing
    await ProtectedZone.deleteMany({});

    const docs = geojsonData.features
      .filter((f) => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
      .filter((f) => {
        const n = (f.properties?.name || '').trim();
        return n.length > 0;
      })
      .map((f) => ({
        zoneId: `OSM_ZONE_${f.id || require('crypto').randomUUID()}`,
        name: f.properties.name.trim(),
        type: 'RESERVED_FOREST',
        geometry: f.geometry,
        sensitivityMultiplier: 1.5,
      }));

    if (docs.length > 0) {
      await ProtectedZone.insertMany(docs);
      console.log(`Successfully seeded ${docs.length} protected zones!`);
    } else {
      console.log('No valid Polygon geometries found to seed.');
    }
  } catch(err) {
    if (err.response) {
      console.error('Overpass API error:', err.response.status, err.response.data);
    } else {
      console.error('Error seeding zones:', err.message);
    }
  } finally {
    // Only close if we are running this script directly
    if (require.main === module) {
      mongoose.connection.close();
    }
  }
}

// Support running directly or being required
if (require.main === module) {
  seedZones();
}

module.exports = { seedZones };
