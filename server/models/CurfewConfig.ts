import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ICurfewConfig extends Document {
  key: string;
  curfewHour: number;
  curfewMinute: number;
  checkIntervalMs: number;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CurfewConfigSchema = new Schema<ICurfewConfig>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
      index: true,
    },
    curfewHour: {
      type: Number,
      min: 0,
      max: 23,
      required: true,
      default: 19,
    },
    curfewMinute: {
      type: Number,
      min: 0,
      max: 59,
      required: true,
      default: 30,
    },
    checkIntervalMs: {
      type: Number,
      min: 60_000,
      required: true,
      default: 600_000,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

export default mongoose.models.CurfewConfig ||
  mongoose.model<ICurfewConfig>('CurfewConfig', CurfewConfigSchema);
