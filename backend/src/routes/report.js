const express = require('express');
const axios = require('axios');
const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:5000';
    const response = await axios.post(`${aiServiceUrl}/api/v1/analysis/report`, req.body, {
      responseType: 'arraybuffer' // important for PDF
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="EcoGuard_AI_Report.pdf"');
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
