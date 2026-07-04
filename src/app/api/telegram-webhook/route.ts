import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db';
import { Lead } from '@/models/Lead';
import { telegramStartTokenSchema } from '@/lib/validation';
import { telegramWebhookLimiter, getClientIp } from '@/lib/rateLimiter';
import {
  sendTelegramDocument,
  sendTelegramMessage,
  verifyTelegramWebhookSecret,
  TelegramDeliveryError,
} from '@/lib/telegram';
import type { TelegramUpdate } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function ok(): NextResponse {
  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // TEMP DEBUG — remove once the flow is confirmed working end-to-end
  console.log('--- Telegram webhook hit ---');
  console.log('Secret header received:', request.headers.get('x-telegram-bot-api-secret-token'));
  console.log('Secret expected (env):', process.env.TELEGRAM_WEBHOOK_SECRET);

  const secretHeader = request.headers.get('x-telegram-bot-api-secret-token');
  if (!verifyTelegramWebhookSecret(secretHeader)) {
    console.log('❌ Secret mismatch — request rejected silently. This is likely your bug.');
    return ok();
  }
  console.log('✅ Secret verified');

  const clientIp = getClientIp(request.headers);
  const rateLimitResult = await telegramWebhookLimiter.check(`tg-webhook:${clientIp}`, 1);
  if (!rateLimitResult.allowed) {
    return ok();
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return ok();
  }

  const message = update.message;
  const text = message?.text?.trim();
  const chatId = message?.chat?.id;

  console.log('Incoming text:', text, '| chatId:', chatId);

  if (!text || !chatId || !text.startsWith('/start')) {
    console.log('❌ Not a /start message — ignoring');
    return ok();
  }

  const parts = text.split(/\s+/);
  const rawToken = parts[1];

  console.log('Extracted token from message:', rawToken ?? '(none — bare /start)');

  if (!rawToken) {
    console.log('Attempting to send "incomplete link" fallback message...');
    await sendTelegramMessage({
      chatId: chatId.toString(),
      text: 'Welcome! It looks like your session link is incomplete. Please use the link provided on our website to receive your brochure.',
    })
      .then(() => console.log('✅ Fallback message sent successfully'))
      .catch((err) => console.error('❌ Failed to send fallback message:', err));
    return ok();
  }

  const tokenResult = telegramStartTokenSchema.safeParse(rawToken);
  if (!tokenResult.success) {
    await sendTelegramMessage({
      chatId: chatId.toString(),
      text: 'This session link appears invalid or expired. Please request a new brochure link from our website.',
    }).catch(() => undefined);
    return ok();
  }

  const token = tokenResult.data;

  await connectToDatabase();

  const lead = await Lead.findOne({ telegramToken: token });

  console.log('Lead found for token?', lead ? `YES (${lead._id})` : 'NO');

  if (!lead) {
    await sendTelegramMessage({
      chatId: chatId.toString(),
      text: 'We could not find a matching request for this link. It may have already been used or expired. Please request a new one from our website.',
    })
      .then(() => console.log('✅ "No lead found" message sent'))
      .catch((err) => console.error('❌ Failed to send "no lead found" message:', err));
    return ok();
  }

  if (lead.isDelivered && lead.telegramChatId) {
    return ok();
  }

  lead.telegramChatId = chatId.toString();

  const brochureUrl = process.env.BROCHURE_PDF_URL;

  if (!brochureUrl) {
    lead.status = 'failed';
    lead.lastDeliveryError = 'BROCHURE_PDF_URL not configured';
    await lead.save();
    return ok();
  }

  try {
    console.log('Sending welcome message to chatId:', chatId);
    await sendTelegramMessage({
      chatId: chatId.toString(),
      text: `Welcome, ${lead.fullName.split(' ')[0]}! Thank you for your interest — your exclusive property brochure is on its way.`,
    });
    console.log('✅ Welcome message sent');

    console.log('Sending document from URL:', brochureUrl);
    await sendTelegramDocument({
      chatId: chatId.toString(),
      documentUrl: brochureUrl,
      caption: 'Your exclusive property brochure. A member of our team will be in touch shortly.',
    });
    console.log('✅ Document sent successfully');

    lead.isDelivered = true;
    lead.status = 'delivered';
    lead.deliveredAt = new Date();
    lead.deliveryAttempts += 1;
    await lead.save();
  } catch (err) {
    console.error('❌ Delivery failed:', err);
    lead.status = 'failed';
    lead.deliveryAttempts += 1;
    lead.lastDeliveryError =
      err instanceof TelegramDeliveryError ? err.message : 'Unknown delivery error';
    await lead.save();
  }

  return ok();
}