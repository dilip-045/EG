const mongoose = require('mongoose');

const ProtectedZoneSchema = new mongoose.Schema({
  zoneId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  type: { type: String, enum: ['RESERVED_FOREST', 'WILDLIFE_SANCTUARY', 'PROTECTED_LAKE'] },
  geometry: { type: mongoose.Schema.Types.Mixed, required: true, index: '2dsphere' }, // GeoJSON Polygon
  sensitivityMultiplier: { type: Number, default: 1.5 }, // Increases risk score if overlap exists
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('ProtectedZone', ProtectedZoneSchema);
