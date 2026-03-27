const mongoose = require('mongoose');

const RegionSchema = new mongoose.Schema(
  {
    regionId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    category: { type: String, enum: ['water', 'forest'], required: true },
    // GeoJSON geometry for Earth Engine clipping
    geometry: { type: mongoose.Schema.Types.Mixed, required: true },
    centroid: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Region', RegionSchema);

