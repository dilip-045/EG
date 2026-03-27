const mongoose = require('mongoose');

async function connectMongo(mongoUri) {
  if (!mongoUri) {
    throw new Error('Missing MONGODB_URI');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri, {
    autoIndex: true,
  });
}

module.exports = { connectMongo };

