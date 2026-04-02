const express = require('express');
const ProtectedZone = require('../models/ProtectedZone');
const router = express.Router();

router.get('/protected', async (req, res, next) => {
  try {
    const zones = await ProtectedZone.find({
      zoneId: { $regex: '^OSM_ZONE_' },
      name: { $exists: true, $nin: ['', null], $not: /^Karnataka Reserve Forest #/ },
    }).lean();
    
    // Construct a FeatureCollection for MapLibre/GeoJSON directly
    const featureCollection = {
      type: 'FeatureCollection',
      features: zones.map(z => ({
        type: 'Feature',
        properties: {
          zoneId: z.zoneId,
          name: z.name,
          type: z.type,
          sensitivityMultiplier: z.sensitivityMultiplier
        },
        geometry: z.geometry
      }))
    };
    
    res.json(featureCollection);
  } catch (err) {
    next(err);
  }
});

router.post('/upload', async (req, res, next) => {
  try {
    // Expects a GeoJSON FeatureCollection in req.body
    const fc = req.body;
    if (!fc || fc.type !== 'FeatureCollection' || !fc.features) {
      return res.status(400).json({ error: 'Body must be a valid GeoJSON FeatureCollection' });
    }
    
    const docs = fc.features.map(f => ({
      zoneId: f.properties.zoneId || require('crypto').randomUUID(),
      name: f.properties.name || 'Unnamed Protected Zone',
      type: f.properties.type || 'RESERVED_FOREST',
      geometry: f.geometry,
      sensitivityMultiplier: f.properties.sensitivityMultiplier || 1.5
    }));
    
    await ProtectedZone.insertMany(docs);
    res.json({ success: true, count: docs.length });
  } catch(err) {
    next(err);
  }
});

module.exports = router;
