/**
 * Domain-wide types for the Luxury Real Estate Lead Capture System.
 * Kept independent of Mongoose so they are safe to import in client components.
 */

export type PreferredChannel = 'whatsapp' | 'telegram';

export type LeadStatus = 'pending' | 'delivered' | 'failed';

export interface UtmParams {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  referrer?: string;
  landingPage?: string;
}

/**
 * Shape of the payload the client submits to POST /api/leads.
 * Mirrors the Zod schema in src/lib/validation.ts — kept in sync manually
 * because the Zod schema is the runtime source of truth.
 */
export interface LeadCaptureInput {
  fullName: string;
  email: string;
  phone: string; // E.164 format, e.g. +14155551234
  preferredChannel: PreferredChannel;
  propertyInterest?: string;
  budgetRange?: string;
  utm?: UtmParams;
  /** Honeypot field — must arrive empty. Bots that autofill it are rejected server-side. */
  companyWebsite?: string;
}

export interface LeadCaptureResponse {
  success: true;
  leadId: string;
  channel: PreferredChannel;
  /** Present only when preferredChannel === 'telegram'. */
  telegramDeepLink?: string;
}

export interface LeadCaptureErrorResponse {
  success: false;
  error: string;
  fieldErrors?: Record<string, string[]>;
}

export interface LeadDocumentShape {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  preferredChannel: PreferredChannel;
  propertyInterest?: string;
  budgetRange?: string;
  telegramToken?: string;
  telegramChatId?: string;
  isDelivered: boolean;
  status: LeadStatus;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  referrer?: string;
  landingPage?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
}

/** Minimal shape of a Telegram "Update" object relevant to our webhook. */
export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    chat: { id: number; type: string };
    text?: string;
    from?: { id: number; first_name?: string; username?: string };
  };
}
