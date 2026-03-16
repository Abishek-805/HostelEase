import express from "express";
import mongoose from "mongoose";
import GateScanRecord from "../models/GateScanRecord";
import { authMiddleware } from "../middleware/auth";
import { requireRoles } from "../middleware/roleGuard";

const router = express.Router();

router.post("/", authMiddleware, requireRoles(["gatekeeper", "admin"]), async (req: any, res) => {
  try {
    const {
      studentUserId,
      gatePassId,
      stage,
      result,
      message,
      latitude,
      longitude,
      metadata,
    } = req.body || {};

    if (!stage || !["EXIT", "CAMPUS_ENTRY", "HOSTEL_ENTRY"].includes(stage)) {
      return res.status(400).json({ error: "Valid stage is required" });
    }

    if (!result || !["SUCCESS", "FAILED"].includes(result)) {
      return res.status(400).json({ error: "Valid result is required" });
    }

    const record = await GateScanRecord.create({
      scannedBy: req.user.id,
      studentUserId: studentUserId && mongoose.Types.ObjectId.isValid(studentUserId) ? studentUserId : undefined,
      gatePassId,
      stage,
      result,
      message,
      latitude,
      longitude,
      metadata,
    });

    return res.status(201).json({ success: true, record });
  } catch (error) {
    console.error("Failed to create gate scan record:", error);
    return res.status(500).json({ error: "Failed to save gate scan record" });
  }
});

router.get("/", authMiddleware, requireRoles(["gatekeeper", "admin"]), async (req: any, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || "50"), 10), 1), 200);
    const query: any = {};

    if (req.user.role.toLowerCase() === "gatekeeper") {
      query.scannedBy = req.user.id;
    }

    if (req.query.stage && ["EXIT", "CAMPUS_ENTRY", "HOSTEL_ENTRY"].includes(String(req.query.stage))) {
      query.stage = req.query.stage;
    }

    if (req.query.result && ["SUCCESS", "FAILED"].includes(String(req.query.result))) {
      query.result = req.query.result;
    }

    const records = await GateScanRecord.find(query)
      .populate("scannedBy", "name registerId role gateNumber")
      .populate("studentUserId", "name registerId hostelBlock roomNumber")
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();

    return res.json({ success: true, records });
  } catch (error) {
    console.error("Failed to fetch gate scan records:", error);
    return res.status(500).json({ error: "Failed to fetch gate scan records" });
  }
});

export default router;
