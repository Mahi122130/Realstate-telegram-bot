# Luxury Real Estate Lead Capture System

Production-ready lead capture platform built on Next.js 15 (App Router), TypeScript,
MongoDB/Mongoose, with dual delivery channels: **WhatsApp Business Cloud API** and
**Telegram Bot API**.

## Architecture

```
src/
├── app/
│   ├── api/
│   │   ├── leads/route.ts              # POST: validate, rate-limit, persist, dispatch
│   │   └── telegram-webhook/route.ts   # POST: correlates /start token -> lead, sends PDF
│   ├── layout.tsx
│   ├── page.tsx                        # Landing page hosting the capture form
│   └── globals.css
├── components/
│   └── forms/
│       └── LeadCaptureForm.tsx         # RHF + Zod, optimistic UI, Telegram redirect
├── lib/
│   ├── db.ts                           # Cached Mongoose connection (serverless-safe)
│   ├── validation.ts                   # Zod schemas (shared client/server)
│   ├── sanitize.ts                     # XSS + NoSQL-injection defenses
│   ├── rateLimiter.ts                  # Token bucket, Redis-ready interface
│   ├── crypto.ts                       # Secure token generation/comparison
│   ├── whatsapp.ts                     # Meta Cloud API client
│   ├── telegram.ts                     # Telegram Bot API client
│   └── cors.ts                         # Origin allowlist CORS headers
├── models/
│   └── Lead.ts                         # Mongoose schema + compound indexes
└── types/
    └── index.ts                        # Shared domain types
```

## Request Flow

### WhatsApp
1. Client submits form → optimistic "Preparing your secure document channel…" UI.
2. `POST /api/leads` validates, rate-limits, persists the lead.
3. Server calls Meta's `/messages` endpoint with an approved template
   (`lead_brochure_delivery`) containing the brochure link.
4. Delivery status (`delivered`/`failed`) is written back to the lead record.

### Telegram
1. Client submits form with `preferredChannel: "telegram"`.
2. `POST /api/leads` generates a cryptographically secure 128-bit token,
   stores it on the lead (`telegramToken`, sparse+unique index), and returns
   `https://t.me/<bot>?start=<token>`.
3. Client immediately redirects the browser to that deep link.
4. User taps "Start" in Telegram → Telegram calls
   `POST /api/telegram-webhook` with `/start <token>`.
5. Webhook verifies the shared secret header, looks up the lead by token,
   maps `telegramChatId`, and calls `sendDocument` to drop the brochure PDF
   directly in the chat.

## Security Measures

- **Input validation**: Zod schema shared by client + server (`lib/validation.ts`).
- **NoSQL injection defense**: `stripMongoOperators` removes `$`-prefixed keys
  and dotted paths from the parsed JSON body before it ever reaches Zod/Mongoose.
- **XSS defense**: `DOMPurify`-based sanitization on all free-text fields
  before persistence (`lib/sanitize.ts`), plus Mongoose's `toJSON.transform`
  strips `telegramToken` from any serialized output.
- **Rate limiting**: Token bucket per client IP (5 burst, 1 token/60s refill)
  on `/api/leads`; separate bucket on the Telegram webhook. Swap
  `MemoryRateLimitStore` for a Redis-backed `RateLimitStore` implementation
  for multi-instance deployments.
- **CORS**: Explicit origin allowlist via `ALLOWED_ORIGINS`; never reflects
  arbitrary origins.
- **Webhook authenticity**: Telegram webhook requires
  `X-Telegram-Bot-Api-Secret-Token` to match `TELEGRAM_WEBHOOK_SECRET`
  (set this when calling Telegram's `setWebhook`).
- **Honeypot field**: `companyWebsite` is visually hidden and must arrive
  empty; bots that autofill every field are rejected.
- **Security headers**: HSTS, X-Frame-Options, X-Content-Type-Options,
  Referrer-Policy, Permissions-Policy set globally in `next.config.js`.
- **Timing-safe comparisons**: `crypto.timingSafeEqual` available for any
  manual token comparisons outside of MongoDB's indexed lookup.

## Database Indexes

```js
{ status: 1, createdAt: -1 }                       // admin list, newest-first
{ preferredChannel: 1, status: 1, createdAt: -1 }   // filter by channel+status
{ utmCampaign: 1, createdAt: -1 }                   // campaign performance views
{ email: 1 }
{ phone: 1 }
{ createdAt: -1 }
{ telegramToken: 1 } (unique, sparse)                // deep-link correlation
```

## Setup

```bash
npm install
cp .env.example .env.local   # fill in real credentials
npm run dev
```

### Telegram webhook registration (one-time, per deployment)

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://your-domain.com/api/telegram-webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```

### WhatsApp template

Create and get Meta approval for a message template named
`lead_brochure_delivery` (or set `WHATSAPP_TEMPLATE_NAME`) with:
- Body variable `{{1}}` — recipient's first name
- A URL button whose variable `{{1}}` is the brochure link's trailing path segment

## Production Notes

- `runtime = 'nodejs'` is set on both API routes (Mongoose requires the
  Node.js runtime, not Edge).
- The in-memory rate limiter is per-process. On multi-instance deployments
  (multiple Lambda/Vercel functions), swap in a Redis-backed `RateLimitStore`
  — the interface in `lib/rateLimiter.ts` is designed for a drop-in swap.
- `Lead.toJSON()` strips `telegramToken` automatically; never expose it via
  any admin API without an explicit, authenticated project.
- Add an authenticated `/api/admin/leads` route (with session/JWT middleware)
  on top of the existing indexes for the administrative panel — this
  deliverable focuses on the public capture + delivery pipeline.
