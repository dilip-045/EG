const http = require('http');
const { Server } = require('socket.io');
const dotenv = require('dotenv');
const cron = require('node-cron');

const { createApp } = require('./app');
const { connectMongo } = require('./db/connection');
const Region = require('./models/Region');
const AnalysisRun = require('./models/AnalysisRun');
const Alert = require('./models/Alert');
const { runAnalysisPython } = require('./services/pythonRunner');

const { seedRegionsIfEmpty } = require('./seed/regionsSeed');
const { sendAlertEmail, buildAlertEmailHtml } = require('./services/emailAlerts');

const riskOrder = { Green: 0, Yellow: 1, Red: 2 };

function shouldSendEmail(level) {
  const minLevel = process.env.ALERT_EMAIL_MIN_LEVEL || 'Red';
  return riskOrder[level] >= riskOrder[minLevel];
}

dotenv.config();

async function start() {
  const {
    PORT = 4000,
    MONGODB_URI,
    ENABLE_SCHEDULER,
    ANALYSIS_INTERVAL_MINUTES = '360',
    MONITOR_MODE = 'karnataka',
  } = process.env;

  await connectMongo(MONGODB_URI);
  await seedRegionsIfEmpty();
  
  // Conditionally trigger zone seeding to avoid 30sec overpass delays on every reload in dev
  // It will run once and skip if already seeded during the same session? Actually seedZones deletes and recreates.
  // We'll call it asynchronously so it doesn't block the server startup!
  const { seedZones } = require('./seed/zones');
  seedZones().catch(err => console.error("Background zone seeding failed:", err));

  const app = createApp({ io: null });

  // Socket.IO server attached to the same HTTP server as Express
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
      methods: ['GET', 'POST'],
    },
  });

  app.set('io', io);

  io.on('connection', (socket) => {
    // Place for auth later (optional)
    socket.on('ping', () => socket.emit('pong'));
  });

  server.listen(PORT, () => {
    console.log(`API running on port ${PORT}`);
  });

  // Optional scheduler for near-real-time updates
  if (ENABLE_SCHEDULER === 'true') {
    const intervalMinutes = Math.max(5, Number(ANALYSIS_INTERVAL_MINUTES));
    const hours = Math.floor(intervalMinutes / 60);
    const remainderMinutes = intervalMinutes % 60;

    // Cron minute field supports only 0-59 for step values.
    // If user provides an interval >= 60 minutes, convert to hour-based schedule when clean.
    const cronExpr =
      hours >= 1 && remainderMinutes === 0 ? `0 */${hours} * * *` : `*/${Math.min(59, intervalMinutes)} * * * *`;

    cron.schedule(cronExpr, async () => {
      try {
        // Basic rolling window:
        // - before: last 30 days
        // - after: last 10 days
        const endAfter = new Date();
        const startAfter = new Date(endAfter.getTime() - 10 * 24 * 60 * 60 * 1000);
        const endBefore = startAfter;
        const startBefore = new Date(endBefore.getTime() - 20 * 24 * 60 * 60 * 1000);

        const format = (d) => d.toISOString().slice(0, 10);

        const before = { startDate: format(startBefore), endDate: format(endBefore) };
        const after = { startDate: format(startAfter), endDate: format(endAfter) };

        const runId = require('crypto').randomUUID();

        const emailTo = process.env.ALERT_EMAIL_TO;
        const makeAlert = async ({ alertRegionId, alertRegionName, type, level, message, centroid, changes }) => {
          const alertId = require('crypto').randomUUID();
          // Convert legacy levels to new enum
          const levelMap = { Green: 'LOW', Yellow: 'MEDIUM', Red: 'HIGH' };
          const alertLevel = levelMap[level] || level;
          const alert = await Alert.create({
            alertId,
            runId,
            regionId: alertRegionId,
            regionName: alertRegionName,
            type,
            level: alertLevel,
            message,
            emailStatus: { sent: false },
          });

          io.emit('alerts:new', alert.toObject ? alert.toObject() : alert);

          if (emailTo && (alertLevel === 'HIGH' || alertLevel === 'CRITICAL')) {
            const html = buildAlertEmailHtml({
              regionName: alertRegionName,
              type,
              level,
              message,
              centroid: centroid || {},
              changes: changes || {},
              beforeAfterRange: `${before.startDate}..${before.endDate} -> ${after.startDate}..${after.endDate}`,
            });

            try {
              const mailRes = await sendAlertEmail({
                to: emailTo,
                subject: `Env Risk Alert: ${alertRegionName} (${level})`,
                html,
              });
              io.emit('alerts:email', { alertId, sent: !!mailRes.sent });
            } catch (err) {
              io.emit('alerts:emailError', { alertId, error: err.message });
            }
          }
        };

        if (MONITOR_MODE === 'karnataka') {
          const pythonResult = await runAnalysisPython({
            mode: 'karnataka',
            before,
            after,
            karnataka: {
              sampleScaleM: Number(process.env.KARNATAKA_SAMPLE_SCALE_M || 5000),
              maxHeatPoints: Number(process.env.KARNATAKA_MAX_HEAT_POINTS || 1000),
              topK: Number(process.env.KARNATAKA_TOP_K || 5),
              topCellBufferM: Number(process.env.KARNATAKA_TOP_CELL_BUFFER_M || 2500),
            },
          });

          await AnalysisRun.create({
            runId,
            before,
            after,
            mode: 'karnataka',
            regions: (pythonResult.regions || []).map((r) => ({
              regionId: r.regionId,
              regionName: r.regionName,
              category: r.category,
              geometry: r.geometry,
              centroid: r.centroid,
              before: r.before,
              after: r.after,
              changes: {
                ndviDropPct: r.changes.ndviDropPct,
                ndwiDropPct: r.changes.ndwiDropPct,
                forestRisk: r.changes.forestRisk,
                waterRisk: r.changes.waterRisk,
                overallRisk: r.changes.overallRisk,
                overallRiskScore: r.changes.overallRiskScore,
                forestLossDetected: r.changes.forestLossDetected,
                waterShrinkDetected: r.changes.waterShrinkDetected,
              },
            })),
            heatPoints: pythonResult.heatPoints || [],
            aoiName: pythonResult.aoiName || 'Karnataka',
            aoiOverallRiskScoreMax: pythonResult.aoiOverallRiskScoreMax || null,
            createdBy: 'scheduler',
          });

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
            await makeAlert({
              alertRegionId: 'karnataka_all',
              alertRegionName: 'Karnataka',
              type: 'FOREST_LOSS',
              level: a.forestRiskLevel || 'Red',
              message: `Forest loss signal detected in Karnataka (max NDVI drop: ${Number(a.forestMaxDropPct || 0).toFixed(2)}%).`,
              centroid: topRegion?.centroid,
              changes: karnatakaChanges,
            });
          }
          if (a.waterShrinkDetectedAny) {
            await makeAlert({
              alertRegionId: 'karnataka_all',
              alertRegionName: 'Karnataka',
              type: 'WATER_SHRINKAGE',
              level: a.waterRiskLevel || 'Red',
              message: `Water body shrinkage signal detected in Karnataka (max NDWI drop: ${Number(a.waterMaxDropPct || 0).toFixed(2)}%).`,
              centroid: topRegion?.centroid,
              changes: karnatakaChanges,
            });
          }
        } else {
          const regions = await Region.find({}).lean();
          const pythonResult = await runAnalysisPython({ mode: 'regions', regions, before, after });

          await AnalysisRun.create({
            runId,
            before,
            after,
            mode: 'regions',
            regions: (pythonResult.regions || []).map((r) => ({
              regionId: r.regionId,
              regionName: r.regionName,
              category: r.category,
              before: r.before,
              after: r.after,
              changes: {
                ndviDropPct: r.changes.ndviDropPct,
                ndwiDropPct: r.changes.ndwiDropPct,
                forestRisk: r.changes.forestRisk,
                waterRisk: r.changes.waterRisk,
                overallRisk: r.changes.overallRisk,
                overallRiskScore: r.changes.overallRiskScore,
                forestLossDetected: r.changes.forestLossDetected,
                waterShrinkDetected: r.changes.waterShrinkDetected,
              },
            })),
            createdBy: 'scheduler',
          });

          // Create alerts per region
          for (const regionResult of pythonResult.regions || []) {
            const { regionId, regionName, changes } = regionResult;
            if (changes.forestLossDetected) {
              await makeAlert({
                alertRegionId: regionId,
                alertRegionName: regionName,
                type: 'FOREST_LOSS',
                level: changes.forestRisk,
                message: `Forest loss signal (NDVI drop): ${changes.ndviDropPct.toFixed(2)}%`,
                centroid: regionResult.centroid,
                changes,
              });
            }
            if (changes.waterShrinkDetected) {
              await makeAlert({
                alertRegionId: regionId,
                alertRegionName: regionName,
                type: 'WATER_SHRINKAGE',
                level: changes.waterRisk,
                message: `Water body shrinkage signal (NDWI drop): ${changes.ndwiDropPct.toFixed(2)}%`,
                centroid: regionResult.centroid,
                changes,
              });
            }
          }
        }

        io.emit('analysis:completed', { runId, createdAt: new Date().toISOString() });
      } catch (err) {
        console.error('Scheduler analysis failed:', err.message);
      }
    });
  }
}

start().catch((err) => {
  console.error('Fatal startup error:', err.message);
  process.exit(1);
});

