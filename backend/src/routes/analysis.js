const express = require('express');
const { z } = require('zod');
const crypto = require('crypto');
const Region = require('../models/Region');
const AnalysisRun = require('../models/AnalysisRun');
const Alert = require('../models/Alert');
const ProtectedZone = require('../models/ProtectedZone');
const { runAnalysisPython } = require('../services/pythonRunner');
const { sendAlertEmail, buildAlertEmailHtml } = require('../services/emailAlerts');

const router = express.Router();

const BodySchema = z.object({
  mode: z.enum(['regions', 'karnataka']).optional().default('regions'),
  regionId: z.string().optional(),
  gridSampleScaleM: z.number().int().positive().optional().default(5000), // 5km default sampling
  maxHeatPoints: z.number().int().nonnegative().optional().default(0),
  topK: z.number().int().nonnegative().optional().default(0),
  before: z.object({ startDate: z.string(), endDate: z.string() }),
  after: z.object({ startDate: z.string(), endDate: z.string() }),
});

const riskOrder = { Green: 0, Yellow: 1, Red: 2 };

function shouldSendEmail(level) {
  const minLevel = process.env.ALERT_EMAIL_MIN_LEVEL || 'Red';
  return riskOrder[level] >= riskOrder[minLevel];
}

router.post('/', async (req, res, next) => {
  try {
    const body = BodySchema.parse(req.body);

    // Call Python Earth Engine processor to compute NDVI/NDWI change + thumbnails
    let pythonResult;
    if (body.mode === 'karnataka') {
      pythonResult = await runAnalysisPython({
        mode: 'karnataka',
        before: body.before,
        after: body.after,
        karnataka: {
          sampleScaleM: body.gridSampleScaleM,
          maxHeatPoints: body.maxHeatPoints,
          topK: body.topK,
          maxDistricts: 30,
          topCellBufferM: 2500, // area shown in the dashboard thumbnails for each top cell
        },
      });
    } else {
      const regionsToProcess = body.regionId
        ? await Region.findOne({ regionId: body.regionId }).lean()
        : await Region.find({}).lean();

      const regionList = body.regionId ? [regionsToProcess] : regionsToProcess;
      if (!regionList || regionList.length === 0) {
        return res.status(404).json({ error: 'No region found for the given regionId' });
      }

      pythonResult = await runAnalysisPython({
        mode: 'regions',
        regions: regionList.map((r) => ({
          regionId: r.regionId,
          name: r.name,
          category: r.category,
          geometry: r.geometry,
          centroid: r.centroid,
        })),
        before: body.before,
        after: body.after,
      });
    }

    const runId = crypto.randomUUID();

    const regions = (pythonResult.regions || []).map((r) => ({
      regionId: r.regionId,
      regionName: r.regionName,
      category: r.category,
      geometry: r.geometry,
      centroid: r.centroid,
      before: r.before,
      after: r.after,
      ai_predictions: r.ai_predictions,
      weather_fusion: r.weather_fusion,
      changes: {
        ndviDropPct: r.changes.ndviDropPct,
        ndwiDropPct: r.changes.ndwiDropPct,
        forestRisk: r.changes.forestRisk,
        waterRisk: r.changes.waterRisk,
        overallRisk: r.changes.overallRisk,
        overallRiskScore: r.changes.overallRiskScore,
        environmentalHealthScore: r.changes.environmentalHealthScore,
        healthCategory: r.changes.healthCategory,
        forestLossDetected: r.changes.forestLossDetected,
        waterShrinkDetected: r.changes.waterShrinkDetected,
        confidence: r.changes.confidence,
        driver: r.changes.driver,
        momentumNdviDropPct: r.changes.momentumNdviDropPct,
        momentumNdwiDropPct: r.changes.momentumNdwiDropPct,
      },
    }));

    if (!regions || regions.length === 0) {
      return res.status(500).json({ error: 'Python processor returned no regions' });
    }

    // Persist run in Mongo
    const runDoc = await AnalysisRun.create({
      runId,
      before: body.before,
      after: body.after,
      mode: body.mode,
      regions,
      heatPoints: pythonResult.heatPoints || [],
      aoiName: pythonResult.aoiName || (body.mode === 'karnataka' ? 'Karnataka' : undefined),
      aoiOverallRiskScoreMax: pythonResult.aoiOverallRiskScoreMax || undefined,
      createdBy: 'api',
    });

    const io = req.app.get('io');
    const alertsCreated = [];

    const emailTo = process.env.ALERT_EMAIL_TO;
    const shouldEmail = !!emailTo;

    const makeAlert = async ({ alertRegionId, alertRegionName, type, level, message, centroid, changes }) => {
      // 1. Upgrade legacy logic: Green->LOW, Yellow->MEDIUM, Red->HIGH
      let alertLevel = 'LOW';
      if (level === 'Red') alertLevel = 'HIGH';
      else if (level === 'Yellow') alertLevel = 'MEDIUM';

      let isInsideProtectedZone = false;

      // 2. Determine if inside protected zone (only if we have centroid data)
      if (centroid && typeof centroid.lng === 'number' && typeof centroid.lat === 'number') {
        const intersection = await ProtectedZone.findOne({
          geometry: {
            $geoIntersects: {
              $geometry: {
                type: 'Point',
                coordinates: [centroid.lng, centroid.lat] // GeoJSON expects [lng, lat]
              }
            }
          }
        });

        if (intersection) {
          isInsideProtectedZone = true;
          // 3. Elevate HIGH alerts to CRITICAL in protected zones
          if (alertLevel === 'HIGH') {
            alertLevel = 'CRITICAL';
            message = `[CRITICAL - Protected Zone: ${intersection.name}] ${message}`;
          }
        }
      }

      const alert = await Alert.create({
        alertId: crypto.randomUUID(),
        runId,
        regionId: alertRegionId,
        regionName: alertRegionName,
        type,
        level: alertLevel,
        message,
        isInsideProtectedZone,
        emailStatus: { sent: false },
      });

      alertsCreated.push(alert);
      try {
        io?.emit('alerts:new', alert.toObject ? alert.toObject() : alert);
      } catch (_) {}

      if (shouldEmail && (alertLevel === 'HIGH' || alertLevel === 'CRITICAL')) {
        try {
          const html = buildAlertEmailHtml({
            regionName: alertRegionName,
            type,
            level,
            message,
            centroid: centroid || {},
            changes: changes || {},
            beforeAfterRange: `${body.before.startDate}..${body.before.endDate} -> ${body.after.startDate}..${body.after.endDate}`,
          });
          const mailRes = await sendAlertEmail({
            to: emailTo,
            subject: `Env Risk Alert: ${alertRegionName} (${alertLevel})`,
            html,
          });
          await Alert.updateOne(
            { alertId: alert.alertId },
            {
              $set: {
                'emailStatus.sent': mailRes.sent,
                'emailStatus.to': emailTo,
                'emailStatus.providerMessageId': mailRes.providerMessageId,
              },
            }
          );
          io?.emit('alerts:email', { alertId: alert.alertId, sent: mailRes.sent });
        } catch (err) {
          // Email errors shouldn't break the analysis run
          io?.emit('alerts:emailError', { alertId: alert.alertId, error: err.message });
        }
      }
    };

    if (body.mode === 'karnataka') {
      const a = pythonResult.alerts || {};
      const topRegion = (pythonResult.regions || []).reduce((best, curr) => {
        const b = Number(best?.changes?.overallRiskScore ?? -1);
        const c = Number(curr?.changes?.overallRiskScore ?? -1);
        return c > b ? curr : best;
      }, null);

      const karnatakaChanges = {
        ndviDropPct: Number.isFinite(Number(a.forestMaxDropPct)) ? Number(a.forestMaxDropPct) : undefined,
        ndwiDropPct: Number.isFinite(Number(a.waterMaxDropPct)) ? Number(a.waterMaxDropPct) : undefined,
        overallRiskScore: Number.isFinite(Number(topRegion?.changes?.overallRiskScore))
          ? Number(topRegion?.changes?.overallRiskScore)
          : undefined,
        forestRisk: a.forestRiskLevel || topRegion?.changes?.forestRisk,
        waterRisk: a.waterRiskLevel || topRegion?.changes?.waterRisk,
        overallRisk: topRegion?.changes?.overallRisk,
      };

      if (a.forestLossDetectedAny) {
        const forestMessage = `Forest loss signal detected in Karnataka (max NDVI drop: ${Number(a.forestMaxDropPct || 0).toFixed(
          2
        )}%).`;
        await makeAlert({
          alertRegionId: 'karnataka_all',
          alertRegionName: 'Karnataka',
          type: 'FOREST_LOSS',
          level: a.forestRiskLevel || 'Red',
          message: forestMessage,
          centroid: topRegion?.centroid,
          changes: karnatakaChanges,
        });
      }
      if (a.waterShrinkDetectedAny) {
        const waterMessage = `Water body shrinkage signal detected in Karnataka (max NDWI drop: ${Number(a.waterMaxDropPct || 0).toFixed(
          2
        )}%).`;
        await makeAlert({
          alertRegionId: 'karnataka_all',
          alertRegionName: 'Karnataka',
          type: 'WATER_SHRINKAGE',
          level: a.waterRiskLevel || 'Red',
          message: waterMessage,
          centroid: topRegion?.centroid,
          changes: karnatakaChanges,
        });
      }
    } else {
      // Persist alerts per top region
      for (const regionResult of pythonResult.regions) {
        const { regionId, regionName, changes } = regionResult;
        if (changes.forestLossDetected) {
          const forestMessage = `Forest loss signal (NDVI drop): ${changes.ndviDropPct.toFixed(2)}%`;
          await makeAlert({
            alertRegionId: regionId,
            alertRegionName: regionName,
            type: 'FOREST_LOSS',
            level: changes.forestRisk,
            message: forestMessage,
            centroid: regionResult.centroid,
            changes,
          });
        }

        if (changes.waterShrinkDetected) {
          const waterMessage = `Water body shrinkage signal (NDWI drop): ${changes.ndwiDropPct.toFixed(2)}%`;
          await makeAlert({
            alertRegionId: regionId,
            alertRegionName: regionName,
            type: 'WATER_SHRINKAGE',
            level: changes.waterRisk,
            message: waterMessage,
            centroid: regionResult.centroid,
            changes,
          });
        }
      }
    }

    io?.emit('analysis:completed', { runId, createdAt: runDoc.createdAt });
    res.json({
      runId,
      createdAt: runDoc.createdAt,
      regions: runDoc.regions,
      heatPoints: runDoc.heatPoints,
      aoiName: runDoc.aoiName,
      alertCount: alertsCreated.length,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/latest', async (req, res, next) => {
  try {
    const limitRegionId = req.query.regionId;
    const mode = req.query.mode;

    const latest = await AnalysisRun.findOne(mode ? { mode } : {})
      .sort({ createdAt: -1 })
      .lean();
    if (!latest) return res.status(404).json({ error: 'No analysis runs found' });

    const regions = limitRegionId
      ? latest.regions.filter((r) => r.regionId === limitRegionId)
      : latest.regions;

    res.json({
      runId: latest.runId,
      createdAt: latest.createdAt,
      before: latest.before,
      after: latest.after,
      regions,
      heatPoints: latest.heatPoints || [],
      aoiName: latest.aoiName,
      aoiOverallRiskScoreMax: latest.aoiOverallRiskScoreMax,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/history', async (req, res, next) => {
  try {
    const mode = req.query.mode;
    const regionId = req.query.regionId;
    const limit = Math.min(Number(req.query.limit || 10), 50);
    const runs = await AnalysisRun.find(mode ? { mode } : {})
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    let series = [];
    if (mode === 'karnataka') {
      series = runs
        .map((run) => ({
          createdAt: run.createdAt,
          overallRiskScore: run.aoiOverallRiskScoreMax || null,
        }))
        .filter((x) => typeof x.overallRiskScore === 'number');
    } else {
      series = runs
        .map((run) => {
          if (!regionId) return null;
          const r = run.regions.find((x) => x.regionId === regionId);
          if (!r) return null;
          return {
            createdAt: run.createdAt,
            overallRiskScore: r.changes.overallRiskScore,
            forestRisk: r.changes.forestRisk,
            waterRisk: r.changes.waterRisk,
            ndviDropPct: r.changes.ndviDropPct,
            ndwiDropPct: r.changes.ndwiDropPct,
          };
        })
        .filter(Boolean);
    }

    res.json({ series });
  } catch (err) {
    next(err);
  }
});

// IMPORTANT: `/history` must be defined before `/:runId` to avoid route capture.
// (Kept as a comment for clarity; the actual ordering is handled by file structure.)

router.get('/:runId', async (req, res, next) => {
  try {
    const run = await AnalysisRun.findOne({ runId: req.params.runId }).lean();
    if (!run) return res.status(404).json({ error: 'Run not found' });
    res.json(run);
  } catch (err) {
    next(err);
  }
});

module.exports = router;

