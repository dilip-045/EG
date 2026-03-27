function classifyRisk(changePct) {
  if (changePct < 5) return { level: 'Green', score: Math.max(0, Math.round(changePct * 6)) };
  if (changePct <= 15) return { level: 'Yellow', score: 30 + Math.round((changePct - 5) * 4) };
  return { level: 'Red', score: 70 + Math.round((changePct - 15) * 2.5) };
}

function maxRiskLevel(levelA, levelB) {
  const order = { Green: 0, Yellow: 1, Red: 2 };
  return order[levelA] >= order[levelB] ? levelA : levelB;
}

module.exports = { classifyRisk, maxRiskLevel };

