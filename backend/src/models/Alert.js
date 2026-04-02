const mongoose = require('mongoose');

const AlertSchema = new mongoose.Schema(
  {
    alertId: { type: String, required: true, unique: true, index: true },
    createdAt: { type: Date, default: () => new Date(), index: true },

    runId: { type: String, required: true, index: true },
    regionId: { type: String, required: true, index: true },
    regionName: { type: String, required: true },

    type: { type: String, enum: ['FOREST_LOSS', 'WATER_SHRINKAGE'], required: true },
    level: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], required: true },
    message: { type: String, required: true },
    isInsideProtectedZone: { type: Boolean, default: false },

    emailStatus: {
      sent: { type: Boolean, default: false },
      to: { type: String },
      providerMessageId: { type: String },
    },
  }
);

module.exports = mongoose.model('Alert', AlertSchema);

