import mongoose from "mongoose";
import logger from "../utils/logger.js";

export async function connectDB() {
  try {
    const mongoURI = process.env.MONGODB_URI;
    if (!mongoURI) {
      logger.warn("MONGODB_URI is not set in environment. Falling back to in-memory/static corpus mode.");
      return null;
    }

    const db = await mongoose.connect(mongoURI, {
      maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE || 20),
      minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE || 2),
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 30000,
      heartbeatFrequencyMS: 10000,
    });

    logger.info(`[Database] MongoDB connected successfully to host: ${db.connection.host}`);
    return db;
  } catch (error) {
    logger.error(`[Database Error] Connection failed: ${error.message}`);
    // Do not crash the application during internet dropouts (offline first resilience style)
    return null;
  }
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("[Database] MongoDB connection closed cleanly.");
  }
}
