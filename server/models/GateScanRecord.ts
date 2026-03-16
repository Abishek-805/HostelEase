import mongoose, { Schema, Document } from "mongoose";

export type GateScanStage = "EXIT" | "CAMPUS_ENTRY" | "HOSTEL_ENTRY";
export type GateScanResult = "SUCCESS" | "FAILED";

export interface IGateScanRecord extends Document {
  scannedBy: mongoose.Types.ObjectId;
  studentUserId?: mongoose.Types.ObjectId;
  gatePassId?: string;
  stage: GateScanStage;
  result: GateScanResult;
  message?: string;
  latitude?: number;
  longitude?: number;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const GateScanRecordSchema = new Schema<IGateScanRecord>(
  {
    scannedBy: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    studentUserId: { type: Schema.Types.ObjectId, ref: "User", index: true },
    gatePassId: { type: String, trim: true, index: true },
    stage: { type: String, enum: ["EXIT", "CAMPUS_ENTRY", "HOSTEL_ENTRY"], required: true, index: true },
    result: { type: String, enum: ["SUCCESS", "FAILED"], required: true, index: true },
    message: { type: String, trim: true, maxlength: 500 },
    latitude: { type: Number },
    longitude: { type: Number },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

GateScanRecordSchema.index({ createdAt: -1 });

export default mongoose.models.GateScanRecord || mongoose.model<IGateScanRecord>("GateScanRecord", GateScanRecordSchema);
