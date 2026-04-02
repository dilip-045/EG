const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');

const regionsRoute = require('./routes/regions');
const analysisRoute = require('./routes/analysis');
const alertsRoute = require('./routes/alerts');
const chatRoute = require('./routes/chat');
const reportRoute = require('./routes/report');

function createApp({ io } = {}) {
  const app = express();

  app.set('io', io);

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || '*',
      credentials: false,
    })
  );
  app.use(compression());
  app.use(express.json({ limit: '10mb' }));
  app.use(morgan('dev'));

  app.get('/health', (req, res) => res.json({ ok: true }));

  app.use('/api/regions', regionsRoute);
  app.use('/api/analysis/runs', analysisRoute);
  app.use('/api/alerts', alertsRoute);
  app.use('/api/chat', chatRoute);
  app.use('/api/report', reportRoute);
  const reportsRoute = require('./routes/reports');
  app.use('/api/reports', reportsRoute);
  const zonesRoute = require('./routes/zones');
  app.use('/api/zones', zonesRoute);
  const predictRoute = require('./routes/predict');
  app.use('/api/predict-risk', predictRoute);
  const citizenReportsRoute = require('./routes/citizenReports');
  app.use('/api/citizen-reports', citizenReportsRoute);

  // Error handler
  app.use((err, req, res, next) => {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message || 'Internal Server Error' });
  });

  return app;
}

module.exports = { createApp };

