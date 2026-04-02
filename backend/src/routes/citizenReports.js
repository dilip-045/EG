const express = require('express');
const crypto = require('crypto');
const CitizenReport = require('../models/CitizenReport');
const router = express.Router();

// GET all citizen reports (with optional status filter)
router.get('/', async (req, res, next) => {
  try {
    const { status, limit = 50 } = req.query;
    const filter = status ? { status } : {};
    const reports = await CitizenReport.find(filter)
      .sort({ createdAt: -1 })
      .limit(Number(limit))
      .lean();
    res.json({ reports });
  } catch (err) {
    next(err);
  }
});

// POST create a new citizen report
router.post('/', async (req, res, next) => {
  try {
    const { reporterName, reporterEmail, location, category, description, imageUrl } = req.body;

    if (!location || typeof location.lat !== 'number' || typeof location.lng !== 'number') {
      return res.status(400).json({ error: 'Location with lat/lng is required.' });
    }
    if (!description || description.trim().length < 10) {
      return res.status(400).json({ error: 'Description must be at least 10 characters.' });
    }

    const report = await CitizenReport.create({
      reportId: crypto.randomUUID(),
      reporterName: reporterName || 'Anonymous',
      reporterEmail,
      location,
      category: category || 'OTHER',
      description,
      imageUrl,
      status: 'PENDING'
    });

    // Emit via socket for real-time dashboard updates
    const io = req.app.get('io');
    try {
      io?.emit('citizen:newReport', report.toObject ? report.toObject() : report);
    } catch (_) {}

    res.status(201).json(report);
  } catch (err) {
    next(err);
  }
});

// PATCH verify or reject a report
router.patch('/:reportId/verify', async (req, res, next) => {
  try {
    const { status, verifiedBy } = req.body;
    if (!['VERIFIED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ error: 'Status must be VERIFIED or REJECTED' });
    }

    const report = await CitizenReport.findOneAndUpdate(
      { reportId: req.params.reportId },
      {
        $set: {
          status,
          verifiedBy: verifiedBy || 'System',
          verifiedAt: new Date()
        }
      },
      { new: true }
    );

    if (!report) return res.status(404).json({ error: 'Report not found' });
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// GET GeoJSON FeatureCollection of all reports (for map markers)
router.get('/geojson', async (req, res, next) => {
  try {
    const reports = await CitizenReport.find().lean();
    const features = reports.map(r => ({
      type: 'Feature',
      properties: {
        reportId: r.reportId,
        category: r.category,
        description: r.description,
        status: r.status,
        reporterName: r.reporterName,
        createdAt: r.createdAt
      },
      geometry: {
        type: 'Point',
        coordinates: [r.location.lng, r.location.lat]
      }
    }));

    res.json({ type: 'FeatureCollection', features });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
