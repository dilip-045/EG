const axios = require('axios');

async function runAnalysisPython({ mode = 'regions', regions = [], before, after, karnataka = null }) {
  const config = {
    mode,
    regions: regions.map((r) => ({
      regionId: r.regionId,
      name: r.name,
      category: r.category,
      geometry: r.geometry,
      centroid: r.centroid,
    })),
    before,
    after,
    outputs: {
      thumbs: true,
    },
    karnataka,
  };

  const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:5000';
  
  try {
    const response = await axios.post(`${aiServiceUrl}/api/v1/analysis/run`, config, {
      headers: {
        'Content-Type': 'application/json'
      },
      timeout: 600000 // 10 minute timeout for long-running EE analysis
    });
    
    return response.data;
  } catch (error) {
    if (error.response) {
      throw new Error(`AI Service Error (${error.response.status}): ${JSON.stringify(error.response.data)}`);
    } else if (error.request) {
      throw new Error(`AI Service unreachable. Make sure the FastAPI service is running on ${aiServiceUrl}`);
    } else {
      throw new Error(`Error communicating with AI Service: ${error.message}`);
    }
  }
}

module.exports = { runAnalysisPython };
