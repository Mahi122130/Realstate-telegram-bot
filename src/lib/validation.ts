import { z } from 'zod';

/**
 * E.164 international phone format: + followed by 8-15 digits.
 * This is intentionally strict — WhatsApp/Telegram APIs both require E.164.
 */
const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/**
 * Single source of truth for lead-capture validation.
 * Reused by the client form (react-hook-form resolver) and the API route,
 * so client and server can never drift out of sync.
 */
export const leadCaptureSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(100, 'Full name is too long')
    .regex(/^[\p{L}\s.'-]+$/u, 'Full name contains invalid characters'),

  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(5)
    .max(254)
    .email('Enter a valid email address'),

  phone: z
    .string()
    .trim()
    .regex(E164_REGEX, 'Enter phone in international format, e.g. +14155551234'),

  preferredChannel: z.enum(['whatsapp', 'telegram'], {
    errorMap: () => ({ message: 'Select a delivery channel' }),
  }),

  propertyInterest: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),

  budgetRange: z
    .string()
    .trim()
    .max(50)
    .optional()
    .transform((v) => (v === '' ? undefined : v)),

  utm: z
    .object({
      utmSource: z.string().trim().max(100).optional(),
      utmMedium: z.string().trim().max(100).optional(),
      utmCampaign: z.string().trim().max(100).optional(),
      utmTerm: z.string().trim().max(100).optional(),
      utmContent: z.string().trim().max(100).optional(),
      referrer: z.string().trim().max(500).optional(),
      landingPage: z.string().trim().max(500).optional(),
    })
    .partial()
    .optional(),

  // Honeypot: must be empty. Real users never see or fill this field (CSS-hidden).
  companyWebsite: z.string().max(0, 'Bot detected').optional().or(z.literal('')),
});

export type LeadCaptureSchema = z.infer<typeof leadCaptureSchema>;

/** Validates a Telegram deep-link start token format before DB lookup. */
export const telegramStartTokenSchema = z
  .string()
  .regex(/^[a-f0-9]{32}$/, 'Malformed token');
