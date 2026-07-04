/**
 * Telegram Bot API client.
 * Docs: https://core.telegram.org/bots/api
 */

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

export class TelegramDeliveryError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'TelegramDeliveryError';
  }
}

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function botApiBase(): string {
  const botToken = getRequiredEnv('TELEGRAM_BOT_TOKEN');
  return `https://api.telegram.org/bot${botToken}`;
}

/**
 * Builds the absolute deep-link the client redirects to. Tapping "Start"
 * in Telegram sends `/start <token>` to our bot, which the webhook uses to
 * correlate the chat back to the originating lead record.
 */
export function buildTelegramDeepLink(token: string): string {
  const botUsername = getRequiredEnv('TELEGRAM_BOT_USERNAME'); // no leading @
  return `https://t.me/${botUsername}?start=${token}`;
}

/**
 * Sends the luxury brochure PDF directly into the user's chat with the bot.
 * Downloads the file into an in-memory Uint8Array first to safely bypass Google Drive's
 * download security gates, then pushes a multipart/form-data upload stream to Telegram.
 */
export async function sendTelegramDocument(params: {
  chatId: string;
  documentUrl: string;
  caption?: string;
}): Promise<{ messageId: number }> {
  const { chatId, documentUrl, caption } = params;

  // 1. Fetch the file into a standard ArrayBuffer
  const fileResponse = await fetch(documentUrl, { signal: AbortSignal.timeout(15_000) });
  if (!fileResponse.ok) {
    throw new Error(`Failed to download document from source URL. Status: ${fileResponse.status}`);
  }

  const arrayBuffer = await fileResponse.arrayBuffer();
  // Safe web-standard binary array mapping (avoids Node legacy Buffer errors)
  const uint8Array = new Uint8Array(arrayBuffer);

  // 2. Build standard web-standard multipart/form-data payload
  const formData = new FormData();
  formData.append('chat_id', chatId);
  formData.append('caption', caption ?? 'Thank you for your interest. Here is your exclusive property brochure.');
  formData.append('parse_mode', 'HTML');

  // Wrap the typed array into a standard Web Blob and attach it with a clear filename
  const fileBlob = new Blob([uint8Array], { type: 'application/pdf' });
  formData.append('document', fileBlob, 'Exclusive_Brochure.pdf');

  // 3. Post the form payload directly to Telegram
  const response = await fetch(`${botApiBase()}/sendDocument`, {
    method: 'POST',
    body: formData, // Next.js and fetch will construct the exact boundary layout for multipart automatically
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await response.json()) as TelegramApiResponse<{ message_id: number }>;

  if (!response.ok || !data.ok || !data.result) {
    throw new TelegramDeliveryError(
      data.description ?? 'Unknown Telegram API error',
      response.status,
    );
  }

  return { messageId: data.result.message_id };
}

/** Sends a plain text confirmation message (used before/around the document). */
export async function sendTelegramMessage(params: {
  chatId: string;
  text: string;
}): Promise<void> {
  const response = await fetch(`${botApiBase()}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: params.chatId,
      text: params.text,
      parse_mode: 'HTML',
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const data = (await response.json()) as TelegramApiResponse<unknown>;
  if (!response.ok || !data.ok) {
    throw new TelegramDeliveryError(data.description ?? 'Unknown Telegram API error', response.status);
  }
}

/**
 * Verifies the `X-Telegram-Bot-Api-Secret-Token` header Telegram attaches
 * to webhook requests when a secret_token was set via setWebhook. This is
 * the primary defense against forged webhook calls hitting our endpoint.
 */
export function verifyTelegramWebhookSecret(headerValue: string | null): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !headerValue) return false;
  return headerValue === expected;
}