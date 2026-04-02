const Region = require('../models/Region');

/**
 * Regions are no longer seeded from hardcoded data.
 * Karnataka mode now uses all 30 GEE-defined districts directly
 * from the Python AI service (gee_client.py → get_karnataka_districts()).
 *
 * This seed function is kept as a no-op for backward compatibility
 * with server.js startup.
 */
async function seedRegionsIfEmpty() {
  // No-op: Karnataka districts are defined in the GEE Python service
  // and processed directly through Earth Engine.
  const count = await Region.countDocuments();
  if (count > 0) return;
  // No seed data needed — all region data comes from GEE
}

module.exports = { seedRegionsIfEmpty };
