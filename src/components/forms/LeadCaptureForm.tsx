'use client';

import { useState, useCallback, useMemo } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Loader2, Send, ShieldCheck, TriangleAlert } from 'lucide-react';
import { leadCaptureSchema, type LeadCaptureSchema } from '@/lib/validation';
import type { LeadCaptureErrorResponse, LeadCaptureResponse, PreferredChannel } from '@/types';

type SubmitPhase = 'idle' | 'submitting' | 'redirecting' | 'success' | 'error';

interface LeadCaptureFormProps {
  /** Optional: pass a specific property/listing id for pre-filled interest. */
  propertyInterest?: string;
  className?: string;
}

function readUtmParams(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const utm: Record<string, string> = {};
  const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
  const mapped: Record<(typeof keys)[number], string> = {
    utm_source: 'utmSource',
    utm_medium: 'utmMedium',
    utm_campaign: 'utmCampaign',
    utm_term: 'utmTerm',
    utm_content: 'utmContent',
  };
  for (const key of keys) {
    const value = params.get(key);
    if (value) utm[mapped[key]] = value;
  }
  if (document.referrer) utm.referrer = document.referrer;
  utm.landingPage = window.location.href;
  return utm;
}

const PHASE_COPY: Record<SubmitPhase, string> = {
  idle: '',
  submitting: 'Preparing your secure document channel…',
  redirecting: 'Opening Telegram to deliver your brochure…',
  success: 'Your brochure is on its way.',
  error: 'Something interrupted your request.',
};

export default function LeadCaptureForm({ propertyInterest, className }: LeadCaptureFormProps) {
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    control,
    watch,
    formState: { errors, isValid },
  } = useForm<LeadCaptureSchema>({
    resolver: zodResolver(leadCaptureSchema),
    mode: 'onBlur',
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      preferredChannel: 'whatsapp',
      propertyInterest: propertyInterest ?? '',
      budgetRange: '',
      companyWebsite: '',
    },
  });

  const selectedChannel = watch('preferredChannel');
  const isBusy = phase === 'submitting' || phase === 'redirecting';

  const channelOptions: Array<{ value: PreferredChannel; label: string; hint: string }> = useMemo(
    () => [
      { value: 'whatsapp', label: 'WhatsApp', hint: 'Instant delivery to your number' },
      { value: 'telegram', label: 'Telegram', hint: 'Opens a secure chat with our concierge bot' },
    ],
    [],
  );

  const onSubmit = useCallback(async (data: LeadCaptureSchema) => {
    setErrorMessage(null);
    // Optimistic UI: transition immediately, don't wait on the network.
    setPhase('submitting');

    try {
      const response = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, utm: readUtmParams() }),
        signal: AbortSignal.timeout(15_000),
      });

      const payload = (await response.json()) as LeadCaptureResponse | LeadCaptureErrorResponse;

      if (!response.ok || !payload.success) {
        const message =
          !payload.success && payload.error ? payload.error : 'Unable to submit your request.';
        setErrorMessage(message);
        setPhase('error');
        return;
      }

      if (payload.channel === 'telegram' && payload.telegramDeepLink) {
        setPhase('redirecting');
        // Brief fluid transition before hand-off so the redirect doesn't
        // feel abrupt, then navigate to the deep link.
        window.setTimeout(() => {
          window.location.href = payload.telegramDeepLink as string;
        }, 600);
        return;
      }

      setPhase('success');
    } catch {
      setErrorMessage('Network error. Please check your connection and try again.');
      setPhase('error');
    }
  }, []);

  return (
    <div className={className}>
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-gold-400/20 bg-slate-950/60 p-8 shadow-luxury backdrop-blur-xl sm:p-10">
        {/* Ambient gold glow accents */}
        <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-gold-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-gold-400/5 blur-3xl" />

        <AnimatePresence mode="wait">
          {phase === 'success' ? (
            <motion.div
              key="success"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="relative flex flex-col items-center gap-4 py-10 text-center"
            >
              <CheckCircle2 className="h-14 w-14 text-gold-400" strokeWidth={1.5} />
              <h3 className="font-serif text-2xl text-white">Request Received</h3>
              <p className="max-w-sm text-sm leading-relaxed text-white/60">
                Your exclusive brochure is being delivered to your WhatsApp now. A member of our
                team will follow up shortly.
              </p>
            </motion.div>
          ) : isBusy ? (
            <motion.div
              key="busy"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="relative flex flex-col items-center gap-5 py-14 text-center"
            >
              <Loader2 className="h-10 w-10 animate-spin text-gold-400" strokeWidth={1.5} />
              <p className="font-serif text-lg text-white">{PHASE_COPY[phase]}</p>
              <div className="h-1 w-48 overflow-hidden rounded-full bg-white/10">
                <div className="h-full w-1/3 animate-shimmer rounded-full bg-gradient-to-r from-transparent via-gold-400 to-transparent bg-[length:200%_100%]" />
              </div>
            </motion.div>
          ) : (
            <motion.form
              key="form"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              className="relative flex flex-col gap-5"
            >
              <header className="mb-1">
                <p className="text-xs font-medium uppercase tracking-[0.2em] text-gold-400">
                  Private Access
                </p>
                <h2 className="mt-2 font-serif text-2xl text-white">Request the Brochure</h2>
                <p className="mt-1 text-sm text-white/50">
                  Receive full pricing, floor plans, and availability instantly.
                </p>
              </header>

              {phase === 'error' && errorMessage && (
                <div className="flex items-start gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <Field label="Full Name" error={errors.fullName?.message}>
                <input
                  {...register('fullName')}
                  type="text"
                  autoComplete="name"
                  placeholder="Alexandra Whitfield"
                  className={inputClasses}
                />
              </Field>

              <Field label="Email Address" error={errors.email?.message}>
                <input
                  {...register('email')}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className={inputClasses}
                />
              </Field>

              <Field label="Phone Number" error={errors.phone?.message}>
                <input
                  {...register('phone')}
                  type="tel"
                  autoComplete="tel"
                  placeholder="+14155551234"
                  className={inputClasses}
                />
              </Field>

              <Field label="Budget Range (optional)" error={errors.budgetRange?.message}>
                <input
                  {...register('budgetRange')}
                  type="text"
                  placeholder="$3M – $5M"
                  className={inputClasses}
                />
              </Field>

              <fieldset>
                <legend className="mb-2 block text-xs font-medium uppercase tracking-wider text-white/50">
                  Deliver via
                </legend>
                <Controller
                  name="preferredChannel"
                  control={control}
                  render={({ field }) => (
                    <div className="grid grid-cols-2 gap-3">
                      {channelOptions.map((option) => {
                        const isActive = field.value === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => field.onChange(option.value)}
                            aria-pressed={isActive}
                            className={`rounded-xl border px-4 py-3 text-left transition-colors ${
                              isActive
                                ? 'border-gold-400 bg-gold-400/10 text-white'
                                : 'border-white/10 bg-white/5 text-white/60 hover:border-white/20'
                            }`}
                          >
                            <span className="block text-sm font-semibold">{option.label}</span>
                            <span className="mt-0.5 block text-xs text-white/40">
                              {option.hint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
              </fieldset>

              {/* Honeypot field — visually and semantically hidden from real users */}
              <div className="absolute -left-[9999px] top-auto h-0 w-0 overflow-hidden" aria-hidden="true">
                <label htmlFor="companyWebsite">Leave this field empty</label>
                <input
                  id="companyWebsite"
                  {...register('companyWebsite')}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>

              <button
                type="submit"
                disabled={!isValid && Object.keys(errors).length > 0}
                className="group mt-2 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-500 to-gold-400 px-6 py-3.5 font-semibold text-slate-950 transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>
                  {selectedChannel === 'telegram' ? 'Continue on Telegram' : 'Send Me the Brochure'}
                </span>
                <Send className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>

              <p className="mt-1 flex items-center justify-center gap-1.5 text-center text-xs text-white/35">
                <ShieldCheck className="h-3.5 w-3.5" />
                Your information is encrypted and never shared with third parties.
              </p>
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

const inputClasses =
  'w-full rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/25 outline-none transition-colors focus:border-gold-400/60 focus:bg-white/[0.07]';

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-white/50">
        {label}
      </span>
      {children}
      {error && <span className="mt-1 block text-xs text-red-300">{error}</span>}
    </label>
  );
}
