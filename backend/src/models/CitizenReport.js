const mongoose = require('mongoose');

const CitizenReportSchema = new mongoose.Schema({
  reportId: { type: String, required: true, unique: true },
  
  // Reporter info (anonymous allowed)
  reporterName: { type: String, default: 'Anonymous' },
  reporterEmail: { type: String },
  
  // Location
  location: {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    address: { type: String } 
  },
  
  // Report content
  category: { 
    type: String, 
    enum: ['DEFORESTATION', 'WATER_POLLUTION', 'ILLEGAL_MINING', 'WILDLIFE_THREAT', 'OTHER'],
    default: 'OTHER'
  },
  description: { type: String, required: true },
  imageUrl: { type: String }, // base64 or URL
  
  // Verification
  status: {
    type: String,
    enum: ['PENDING', 'VERIFIED', 'REJECTED'],
    default: 'PENDING'
  },
  verifiedBy: { type: String },
  verifiedAt: { type: Date },
  
  // Satellite cross-reference
  satelliteMatch: {
    matched: { type: Boolean, default: false },
    analysisRunId: { type: String },
    matchConfidence: { type: Number } // 0-1
  },
  
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('CitizenReport', CitizenReportSchema);
