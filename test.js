const axios = require('axios');

async function test() {
  try {
    const payload = {
      mode: 'karnataka',
      gridSampleScaleM: 5000,
      maxHeatPoints: 10,
      topK: 1,
      before: { startDate: '2026-02-24', endDate: '2026-03-26' },
      after: { startDate: '2026-03-26', endDate: '2026-04-25' },
    };
    const res = await axios.post('http://localhost:4000/api/analysis/runs', payload);
    console.log("Success:", res.data);
  } catch (err) {
    if (err.response) {
      console.log("Error status:", err.response.status);
      console.log("Error data:", err.response.data);
    } else {
      console.error(err.message);
    }
  }
}
test();
