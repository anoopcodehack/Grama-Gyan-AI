import express from "express";
import mongoose from "mongoose";

const router = express.Router();

router.get("/health", (req, res) => {
  const readyState = mongoose.connection.readyState;
  res.json({
    status: "healthy",
    dbConnected: readyState === 1,
    dbReadyState: readyState,
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
});

router.get("/ready", (req, res) => {
  const dbRequired = Boolean(process.env.MONGODB_URI);
  const dbConnected = mongoose.connection.readyState === 1;
  if (dbRequired && !dbConnected) {
    return res.status(503).json({
      status: "degraded",
      dbConnected: false,
      message: "Database connection not ready"
    });
  }
  res.json({
    status: "ready",
    dbConnected,
    timestamp: new Date().toISOString()
  });
});

export default router;
