const express = require('express');
const Alert = require('../models/Alert');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit || 50), 200);
    const alerts = await Alert.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json({ alerts });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

