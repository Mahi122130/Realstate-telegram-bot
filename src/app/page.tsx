import LeadCaptureForm from '@/components/forms/LeadCaptureForm';

export default function HomePage() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4 py-16">
      {/* Background texture */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(212,175,55,0.8) 1px, transparent 0)',
          backgroundSize: '32px 32px',
        }}
      />
      <div className="pointer-events-none absolute left-1/2 top-0 h-[500px] w-[900px] -translate-x-1/2 rounded-full bg-gold-400/[0.06] blur-[120px]" />

      <div className="relative z-10 flex w-full max-w-5xl flex-col items-center gap-12 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-md text-center lg:text-left">
          <p className="text-xs font-medium uppercase tracking-[0.3em] text-gold-400">
            The Meridian Collection
          </p>
          <h1 className="mt-4 font-serif text-4xl leading-tight text-white sm:text-5xl">
            Own a Piece of the Skyline
          </h1>
          <p className="mt-4 text-white/50">
            A limited collection of residences with panoramic views, private elevators, and
            bespoke interiors. Request the full brochure below.
          </p>
        </div>

        <LeadCaptureForm />
      </div>
    </main>
  );
}
