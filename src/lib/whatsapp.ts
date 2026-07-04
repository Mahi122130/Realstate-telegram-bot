/**
 * Meta WhatsApp Business Cloud API client.
 * Docs: https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages
 *
 * Requires an approved message template (e.g. "lead_brochure_delivery")
 * since businesses cannot free-form message a user who hasn't messaged
 * them first within the 24h session window.
 */

const WHATSAPP_API_VERSION = 'v21.0';

interface SendWhatsappTemplateParams {
  toPhoneE164: string; // e.g. +14155551234
  fullName: string;
  brochureUrl: string;
}

interface WhatsappApiSuccess {
  messaging_product: 'whatsapp';
  contacts: Array<{ input: string; wa_id: string }>;
  messages: Array<{ id: string }>;
}

interface WhatsappApiError {
  error: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

export class WhatsappDeliveryError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'WhatsappDeliveryError';
  }
}

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Sends the approved "lead_brochure_delivery" template to the lead's phone
 * number. The template is expected to have two body variables: the lead's
 * first name and the brochure link (a call-to-action URL button variable in
 * a production template is preferable to embedding raw links in body text —
 * adjust `components` to match your approved template exactly).
 */
export async function sendWhatsappBrochureTemplate({
  toPhoneE164,
  fullName,
  brochureUrl,
}: SendWhatsappTemplateParams): Promise<{ messageId: string }> {
  const phoneNumberId = getRequiredEnv('WHATSAPP_PHONE_NUMBER_ID');
  const accessToken = getRequiredEnv('WHATSAPP_ACCESS_TOKEN');
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME ?? 'lead_brochure_delivery';
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG ?? 'en_US';

  const firstName = fullName.trim().split(/\s+/)[0] ?? fullName;

  const response = await fetch(
    `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toPhoneE164.replace('+', ''), // Meta expects digits only, no leading +
        type: 'template',
        template: {
          name: templateName,
          language: { code: templateLang },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: firstName }],
            },
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: brochureUrl.split('/').pop() ?? '' }],
            },
          ],
        },
      }),
      // Fail fast — a lead-capture request shouldn't hang on a slow upstream.
      signal: AbortSignal.timeout(10_000),
    },
  );

  const data = (await response.json()) as WhatsappApiSuccess | WhatsappApiError;

  if (!response.ok || 'error' in data) {
    const errMessage = 'error' in data ? data.error.message : 'Unknown WhatsApp API error';
    throw new WhatsappDeliveryError(errMessage, response.status);
  }

  const messageId = data.messages[0]?.id;
  if (!messageId) {
    throw new WhatsappDeliveryError('WhatsApp API returned no message id');
  }

  return { messageId };
}
