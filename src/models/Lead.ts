import { Schema, model, models, Types, type Model, type Document } from 'mongoose';
import type { PreferredChannel, LeadStatus } from '@/types';

export interface LeadDocument extends Document {
  _id: Types.ObjectId;
  fullName: string;
  email: string;
  phone: string;
  preferredChannel: PreferredChannel;
  propertyInterest?: string;
  budgetRange?: string;

  // Telegram delivery pipeline
  telegramToken?: string;
  telegramChatId?: string;

  // Delivery/lifecycle tracking
  isDelivered: boolean;
  status: LeadStatus;
  deliveryAttempts: number;
  lastDeliveryError?: string;
  deliveredAt?: Date;

  // UTM / acquisition tracking
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  referrer?: string;
  landingPage?: string;

  // Request metadata (useful for fraud review / rate-limit audits)
  ipAddress?: string;
  userAgent?: string;

  createdAt: Date;
  updatedAt: Date;
}

const LeadSchema = new Schema<LeadDocument>(
  {
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    phone: {
      type: String,
      required: [true, 'Phone is required'],
      trim: true,
      maxlength: 20,
    },
    preferredChannel: {
      type: String,
      enum: ['whatsapp', 'telegram'],
      required: true,
    },
    propertyInterest: { type: String, trim: true, maxlength: 200 },
    budgetRange: { type: String, trim: true, maxlength: 50 },

    telegramToken: {
      type: String,
      // sparse+unique: only Telegram leads have a token, and each must be unique
      unique: true,
      sparse: true,
      index: true,
    },
    telegramChatId: { type: String, trim: true, maxlength: 32 },

    isDelivered: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['pending', 'delivered', 'failed'],
      default: 'pending',
    },
    deliveryAttempts: { type: Number, default: 0 },
    lastDeliveryError: { type: String, maxlength: 500 },
    deliveredAt: { type: Date },

    utmSource: { type: String, trim: true, maxlength: 100 },
    utmMedium: { type: String, trim: true, maxlength: 100 },
    utmCampaign: { type: String, trim: true, maxlength: 100 },
    utmTerm: { type: String, trim: true, maxlength: 100 },
    utmContent: { type: String, trim: true, maxlength: 100 },
    referrer: { type: String, trim: true, maxlength: 500 },
    landingPage: { type: String, trim: true, maxlength: 500 },

    ipAddress: { type: String, trim: true, maxlength: 45 }, // IPv6-safe length
    userAgent: { type: String, trim: true, maxlength: 300 },
  },
  {
    timestamps: true,
    // Never leak internal tokens through default JSON serialization.
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.telegramToken;
        delete ret.__v;
        return ret;
      },
    },
  },
);

/**
 * Compound indexes tuned for the admin panel's common query/filter/sort patterns:
 * - list leads by status, most recent first
 * - filter by channel + status
 * - filter by acquisition campaign, most recent first
 * - free-text-ish lookup by email/phone (exact match, still indexed)
 */
LeadSchema.index({ status: 1, createdAt: -1 });
LeadSchema.index({ preferredChannel: 1, status: 1, createdAt: -1 });
LeadSchema.index({ utmCampaign: 1, createdAt: -1 });
LeadSchema.index({ email: 1 });
LeadSchema.index({ phone: 1 });
LeadSchema.index({ createdAt: -1 });

export const Lead: Model<LeadDocument> =
  (models.Lead as Model<LeadDocument>) || model<LeadDocument>('Lead', LeadSchema);
