const express = require('express');
const Region = require('../models/Region');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const regions = await Region.find({}).sort({ category: 1, name: 1 }).lean();
    res.json({ regions });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

