const express = require('express');
const router = express.Router();

router.post('/', async (req, res, next) => {
  try {
    const { message } = req.body;
    
    // Mocking Gemini LLM latency
    await new Promise(resolve => setTimeout(resolve, 800));

    let reply = "I'm still learning! But I can help track environmental risk based on satellite data.";
    const lowerMessage = (message || '').toLowerCase();
    
    if (lowerMessage.includes('risk') || lowerMessage.includes('alert')) {
      reply = "Right now, the most critical risks relate to NDVI (deforestation) drops over 15% in Red zones. Check the heatmap!";
    } else if (lowerMessage.includes('how') || lowerMessage.includes('work')) {
      reply = "I use PyTorch, Isolation Forests, and Google Earth Engine to fuse satellite imagery with climatic data to compute near real-time deforestation confidence.";
    }

    res.json({ reply });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
