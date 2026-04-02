const mongoose = require('mongoose');

const RegionAnalysisSchema = new mongoose.Schema(
  {
    regionId: { type: String, required: true },
    regionName: { type: String, required: true },
    category: { type: String, enum: ['water', 'forest'], required: true },

    // Optional, for map overlays (karnataka mode top-cells provide these)
    geometry: { type: mongoose.Schema.Types.Mixed, required: false },
    centroid: {
      lat: { type: Number },
      lng: { type: Number },
    },

    before: {
      startDate: { type: String, required: true },
      endDate: { type: String, required: true },
      ndviMean: { type: Number, required: true },
      ndwiMean: { type: Number, required: true },
      trueColorThumbUrl: { type: String, required: true },
      ndviThumbUrl: { type: String, required: true },
      ndwiThumbUrl: { type: String, required: true },
    },
    after: {
      startDate: { type: String, required: true },
      endDate: { type: String, required: true },
      ndviMean: { type: Number, required: true },
      ndwiMean: { type: Number, required: true },
      trueColorThumbUrl: { type: String, required: true },
      ndviThumbUrl: { type: String, required: true },
      ndwiThumbUrl: { type: String, required: true },
    },

    ai_predictions: { type: mongoose.Schema.Types.Mixed },
    weather_fusion: { type: mongoose.Schema.Types.Mixed },

    changes: {
      ndviDropPct: { type: Number, required: true }, // forest loss signal
      ndwiDropPct: { type: Number, required: true }, // water shrink signal
      forestRisk: { type: String, enum: ['Green', 'Yellow', 'Red'], required: true },
      waterRisk: { type: String, enum: ['Green', 'Yellow', 'Red'], required: true },
      overallRisk: { type: String, enum: ['Green', 'Yellow', 'Red'], required: true },
      overallRiskScore: { type: Number, required: true }, // 0-100

      environmentalHealthScore: { type: Number }, // 0-100 calculated by AI service
      healthCategory: { type: String, enum: ['Safe', 'Warning', 'Critical'] }, // safe, warning, critical

      forestLossDetected: { type: Boolean, required: true },
      waterShrinkDetected: { type: Boolean, required: true },

      // AI/ML helpful extras (optional)
      confidence: { type: Number }, // 0..1 (valid pixel coverage)
      driver: { type: String }, // human-readable explanation
      momentumNdviDropPct: { type: Number }, // change in NDVI drop vs previous window
      momentumNdwiDropPct: { type: Number }, // change in NDWI drop vs previous window
    },
  },
  { _id: false }
);

const AnalysisRunSchema = new mongoose.Schema(
  {
    runId: { type: String, required: true, unique: true, index: true },
    createdAt: { type: Date, default: () => new Date() },

    before: {
      startDate: { type: String, required: true },
      endDate: { type: String, required: true },
    },
    after: {
      startDate: { type: String, required: true },
      endDate: { type: String, required: true },
    },

    // Monitor mode:
    // - regions: user-defined region polygons (legacy)
    // - karnataka: whole AOI scan, returns top-K cells in `regions` + full heatmap in `heatPoints`
    mode: { type: String, enum: ['regions', 'karnataka'], default: 'regions', index: true },
    regions: { type: [RegionAnalysisSchema], required: true },

    // For karnataka mode:
    // heatPoints: [[lat, lng, intensity(0..1)], ...] used by the Leaflet heatmap overlay.
    heatPoints: { type: Array, default: [] },
    aoiName: { type: String },
    aoiOverallRiskScoreMax: { type: Number },

    createdBy: { type: String },
  }
);

AnalysisRunSchema.index({ createdAt: -1 });

const AnalysisRun = mongoose.model('AnalysisRun', AnalysisRunSchema);
module.exports = AnalysisRun;

