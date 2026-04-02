const express = require('express');
const axios = require('axios');
const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:5000';
    // Forward the POST request payload to the AI service
    const response = await axios.post(`${aiServiceUrl}/api/v1/analysis/predict-risk`, req.body);
    res.json(response.data);
  } catch (err) {
    if (err.response) {
      res.status(err.response.status).json(err.response.data);
    } else {
      next(err);
    }
  }
});

module.exports = router;
