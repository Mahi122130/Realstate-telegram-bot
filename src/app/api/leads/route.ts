import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { Lead } from '@/models/Lead';
import { leadCaptureSchema } from '@/lib/validation';
import { stripMongoOperators, sanitizeObjectStrings, normalizePhone } from '@/lib/sanitize';
import { leadSubmissionLimiter, getClientIp } from '@/lib/rateLimiter';
import { generateSecureToken } from '@/lib/crypto';
import { buildTelegramDeepLink } from '@/lib/telegram';
import { sendWhatsappBrochureTemplate, WhatsappDeliveryError } from '@/lib/whatsapp';
import { resolveCorsHeaders } from '@/lib/cors';
import type { LeadCaptureErrorResponse, LeadCaptureResponse } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function jsonError(
  body: LeadCaptureErrorResponse,
  status: number,
  extraHeaders: HeadersInit = {},
): NextResponse {
  return NextResponse.json(body, { status, headers: extraHeaders });
}

export async function OPTIONS(request: NextRequest): Promise<NextResponse> {
  const origin = request.headers.get('origin');
  return new NextResponse(null, { status: 204, headers: resolveCorsHeaders(origin) });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const origin = request.headers.get('origin');
  const corsHeaders = resolveCorsHeaders(origin);

  // ---------------------------------------------------------------------
  // 1. Rate limiting (token bucket, keyed by client IP)
  // ---------------------------------------------------------------------
  const clientIp = getClientIp(request.headers);
  const rateLimitResult = await leadSubmissionLimiter.check(`lead:${clientIp}`, 1);

  if (!rateLimitResult.allowed) {
    return jsonError(
      { success: false, error: 'Too many requests. Please try again shortly.' },
      429,
      {
        ...corsHeaders,
        'Retry-After': Math.ceil(rateLimitResult.retryAfterMs / 1000).toString(),
      },
    );
  }

  // ---------------------------------------------------------------------
  // 2. Parse + defend against NoSQL injection before any validation runs
  // ---------------------------------------------------------------------
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError({ success: false, error: 'Malformed JSON body.' }, 400, corsHeaders);
  }

  if (typeof rawBody !== 'object' || rawBody === null) {
    return jsonError({ success: false, error: 'Invalid request body.' }, 400, corsHeaders);
  }

  const cleanedBody = stripMongoOperators(rawBody as Record<string, unknown>);

  // ---------------------------------------------------------------------
  // 3. Schema validation (Zod) — server-side source of truth
  // ---------------------------------------------------------------------
  const parseResult = leadCaptureSchema.safeParse(cleanedBody);

  if (!parseResult.success) {
    const fieldErrors = parseResult.error.flatten().fieldErrors as Record<string, string[]>;
    return jsonError(
      { success: false, error: 'Validation failed.', fieldErrors },
      422,
      corsHeaders,
    );
  }

  const input = parseResult.data;

  // Honeypot check — silently reject bots without revealing detection logic.
  if (input.companyWebsite) {
    return jsonError({ success: false, error: 'Submission rejected.' }, 400, corsHeaders);
  }

  // ---------------------------------------------------------------------
  // 4. Sanitize free-text fields (defense-in-depth against stored XSS)
  // ---------------------------------------------------------------------
  const sanitized = sanitizeObjectStrings({
    fullName: input.fullName,
    propertyInterest: input.propertyInterest ?? '',
    budgetRange: input.budgetRange ?? '',
  });

  const phone = normalizePhone(input.phone);

  // ---------------------------------------------------------------------
  // 5. Persist lead
  // ---------------------------------------------------------------------
  await connectToDatabase();

  const isTelegram = input.preferredChannel === 'telegram';
  const telegramToken = isTelegram ? generateSecureToken() : undefined;

  const lead = await Lead.create({
    fullName: sanitized.fullName,
    email: input.email,
    phone,
    preferredChannel: input.preferredChannel,
    propertyInterest: sanitized.propertyInterest || undefined,
    budgetRange: sanitized.budgetRange || undefined,
    telegramToken,
    status: 'pending',
    isDelivered: false,
    utmSource: input.utm?.utmSource,
    utmMedium: input.utm?.utmMedium,
    utmCampaign: input.utm?.utmCampaign,
    utmTerm: input.utm?.utmTerm,
    utmContent: input.utm?.utmContent,
    referrer: input.utm?.referrer,
    landingPage: input.utm?.landingPage,
    ipAddress: clientIp,
    userAgent: request.headers.get('user-agent') ?? undefined,
  });

  // ---------------------------------------------------------------------
  // 6. Fork execution by channel
  // ---------------------------------------------------------------------
  if (isTelegram && telegramToken) {
    const telegramDeepLink = buildTelegramDeepLink(telegramToken);

    const response: LeadCaptureResponse = {
      success: true,
      leadId: lead._id.toString(),
      channel: 'telegram',
      telegramDeepLink,
    };
    return NextResponse.json(response, { status: 201, headers: corsHeaders });
  }

  // WhatsApp: fire the Meta Cloud API template request directly. We attempt
  // delivery synchronously (with a bounded timeout in the client) so the
  // lead's `status`/`isDelivered` reflects reality immediately; failures are
  // recorded but do not block the 201 response to the browser — the record
  // has already been persisted and can be retried from the admin panel.
  const brochureUrl = process.env.BROCHURE_PDF_URL;

  if (!brochureUrl) {
    lead.status = 'failed';
    lead.lastDeliveryError = 'BROCHURE_PDF_URL not configured';
    await lead.save();
  } else {
    try {
      await sendWhatsappBrochureTemplate({
        toPhoneE164: phone,
        fullName: sanitized.fullName,
        brochureUrl,
      });
      lead.isDelivered = true;
      lead.status = 'delivered';
      lead.deliveredAt = new Date();
      lead.deliveryAttempts += 1;
      await lead.save();
    } catch (err) {
      lead.status = 'failed';
      lead.deliveryAttempts += 1;
      lead.lastDeliveryError =
        err instanceof WhatsappDeliveryError ? err.message : 'Unknown delivery error';
      await lead.save();
      // We still return 201: the lead was captured successfully even though
      // the outbound message failed. Surface this via the admin panel.
    }
  }

  const response: LeadCaptureResponse = {
    success: true,
    leadId: lead._id.toString(),
    channel: 'whatsapp',
  };
  return NextResponse.json(response, { status: 201, headers: corsHeaders });
}
