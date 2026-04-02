const express = require('express');
const axios = require('axios');
const AnalysisRun = require('../models/AnalysisRun');
const Alert = require('../models/Alert');

const router = express.Router();

router.get('/summary', async (req, res, next) => {
  try {
    const { type = 'Weekly' } = req.query; // Weekly or Monthly
    const days = type.toLowerCase() === 'monthly' ? 30 : 7;
    
    // Calculate date range
    const now = new Date();
    const startDate = new Date();
    startDate.setDate(now.getDate() - days);

    // Fetch analysis runs in this period
    const runs = await AnalysisRun.find({ createdAt: { $gte: startDate } }).lean();
    
    // Fetch alerts in this period
    const alerts = await Alert.find({ createdAt: { $gte: startDate } }).lean();
    
    let totalForestDrop = 0;
    let totalWaterDrop = 0;
    let regionsCount = 0;
    
    const regionScores = [];
    
    runs.forEach(run => {
      run.regions.forEach(r => {
        totalForestDrop += (r.changes.ndviDropPct || 0);
        totalWaterDrop += (r.changes.ndwiDropPct || 0);
        regionsCount++;
        
        regionScores.push({
          regionName: r.regionName,
          score: r.changes.overallRiskScore || 0,
          healthCategory: r.changes.healthCategory || 'Unknown'
        });
      });
    });
    
    const avgForestDrop = regionsCount > 0 ? (totalForestDrop / regionsCount) : 0;
    const avgWaterDrop = regionsCount > 0 ? (totalWaterDrop / regionsCount) : 0;
    
    // Sort regions by risk score ascending (0 = max risk) wait, is score 0 max risk? 
    // In classify_risk, x>15 => Red = score 70+. So higher overallScore is higher risk.
    regionScores.sort((a, b) => b.score - a.score);
    const topRiskRegions = regionScores.slice(0, 5); // top 5 worst
    
    const alertsSummary = {
      'LOW': 0,
      'MEDIUM': 0,
      'HIGH': 0,
      'CRITICAL': 0
    };
    
    alerts.forEach(a => {
      if (alertsSummary[a.level] !== undefined) {
        alertsSummary[a.level]++;
      }
    });

    const summaryData = {
      type,
      generatedAt: now.toISOString(),
      totalAnalysisRuns: runs.length,
      avgForestDrop,
      avgWaterDrop,
      topRiskRegions,
      alertsSummary
    };

    // Forward to AI service for PDF generation
    const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:5000';
    const response = await axios.post(`${aiServiceUrl}/api/v1/analysis/report/summary`, summaryData, {
      responseType: 'arraybuffer' // important for PDF
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="EcoGuard_${type}_Report.pdf"`);
    res.send(response.data);

  } catch (err) {
    if (err.response) {
      res.status(err.response.status).send(err.response.data);
    } else {
      next(err);
    }
  }
});

module.exports = router;
