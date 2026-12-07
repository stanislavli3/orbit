import { useState } from 'react';
import { useSignIn } from '@clerk/clerk-react';
import { Loader2 } from 'lucide-react';
import { RangeBar, money } from './shell/kit';

function OrbitMark({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const box = size === 'lg' ? 'size-9 rounded-lg' : 'size-7 rounded-md';
  const icon = size === 'lg' ? 'size-5' : 'size-4';
  return (
    <div className={`${box} bg-ink flex items-center justify-center shrink-0`}>
      <svg viewBox="0 0 16 16" className={icon} aria-hidden="true">
        <circle cx="8" cy="8" r="5.25" fill="none" stroke="white" strokeWidth="1.6" />
        <circle cx="12.4" cy="4.2" r="1.9" fill="var(--brand)" stroke="var(--ink)" strokeWidth="0.8" />
      </svg>
    </div>
  );
}

/* Static illustration of the product's core view. Labelled as sample data. */
const SAMPLE = [
  { part: 'ORB-1042', name: 'Bracket, 6061-T6, anodized', low: 14.2, likely: 16.8, high: 19.9, quote: 18.4 },
  { part: 'ORB-2210', name: 'Housing, cast A380', low: 41.0, likely: 46.5, high: 53.0, quote: 61.2 },
  { part: 'ORB-0318', name: 'Shaft, 303 SS, turned', low: 7.1, likely: 8.3, high: 9.6, quote: 8.0 },
];

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M17.64 9.20455C17.64 8.56637 17.5827 7.95273 17.4764 7.36364H9V10.845H13.8436C13.635 11.9700 13.0009 12.9232 12.0477 13.5614V15.8195H14.9564C16.6582 14.2527 17.64 11.9455 17.64 9.20455Z" fill="#4285F4"/>
      <path d="M9 18C11.43 18 13.4673 17.1941 14.9564 15.8195L12.0477 13.5614C11.2418 14.1014 10.2109 14.4204 9 14.4204C6.65591 14.4204 4.67182 12.8373 3.96409 10.71H0.957275V13.0418C2.43818 15.9832 5.48182 18 9 18Z" fill="#34A853"/>
      <path d="M3.96409 10.71C3.78409 10.17 3.68182 9.59318 3.68182 9C3.68182 8.40682 3.78409 7.83 3.96409 7.29V4.95818H0.957275C0.347727 6.17318 0 7.54773 0 9C0 10.4523 0.347727 11.8268 0.957275 13.0418L3.96409 10.71Z" fill="#FBBC05"/>
      <path d="M9 3.57955C10.3214 3.57955 11.5077 4.03364 12.4405 4.92545L15.0218 2.34409C13.4632 0.891818 11.4259 0 9 0C5.48182 0 2.43818 2.01682 0.957275 4.95818L3.96409 7.29C4.67182 5.16273 6.65591 3.57955 9 3.57955Z" fill="#EA4335"/>
    </svg>
  );
}

export function SignInPage() {
  const { signIn, isLoaded } = useSignIn();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGoogleSignIn = async () => {
    if (googleLoading) return;
    setError('');
    setGoogleLoading(true);
    if (!isLoaded || !signIn) {
      setError('Clerk not ready — please refresh the page.');
      setGoogleLoading(false);
      return;
    }
    try {
      await signIn.authenticateWithRedirect({
        strategy: 'oauth_google',
        redirectUrl: `${window.location.origin}/sso-callback`,
        redirectUrlComplete: `${window.location.origin}/`,
      });
    } catch (err: unknown) {
      const clerkErr = err as { errors?: Array<{ longMessage?: string; message?: string }> };
      const msg = clerkErr?.errors?.[0]?.longMessage
        ?? clerkErr?.errors?.[0]?.message
        ?? (err instanceof Error ? err.message : 'Something went wrong. Please try again.');
      setError(msg);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="w-full min-h-screen flex bg-canvas">
      {/* Left: what Orbit is */}
      <div className="hidden lg:flex lg:w-[54%] flex-col justify-between border-r border-line px-12 py-10">
        <div className="flex items-center gap-2.5">
          <OrbitMark />
          <span className="text-[14px] font-semibold text-ink tracking-[-0.01em]">Orbit</span>
        </div>

        <div className="max-w-[520px]">
          <div className="eyebrow mb-3">Should-cost for small manufacturers</div>
          <h1 className="text-[30px] leading-[1.15] font-semibold text-ink tracking-[-0.025em]">
            One cost picture for engineering and purchasing.
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-ink-3 max-w-[440px]">
            Every part priced from its drawing, its BOM and your past quotes, with the basis shown next to the number.
          </p>

          <div className="mt-8 bg-surface border border-line rounded-lg shadow-xs overflow-hidden">
            <div className="flex items-center justify-between h-9 px-4 border-b border-line">
              <span className="eyebrow">Should-cost vs. quote</span>
              <span className="text-[11px] text-ink-4">Sample data</span>
            </div>
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="bg-canvas h-8">
                  <th className="eyebrow text-left font-medium px-4">Part</th>
                  <th className="eyebrow text-left font-medium px-2">Range</th>
                  <th className="eyebrow text-right font-medium px-4">Quote</th>
                </tr>
              </thead>
              <tbody>
                {SAMPLE.map((r) => {
                  const over = r.quote > r.high;
                  return (
                    <tr key={r.part} className="h-10 border-t border-line">
                      <td className="px-4">
                        <div className="font-mono text-[11.5px] text-ink">{r.part}</div>
                        <div className="text-[11.5px] text-ink-3 truncate max-w-[180px]">{r.name}</div>
                      </td>
                      <td className="px-2">
                        <RangeBar low={r.low} likely={r.likely} high={r.high} marker={r.quote} width={140} />
                      </td>
                      <td className={`px-4 text-right num font-medium ${over ? 'text-negative' : 'text-ink'}`}>
                        {money(r.quote)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <p className="text-[12px] text-ink-4">Built for the people who design parts and the people who buy them.</p>
      </div>

      {/* Right: sign in */}
      <div className="flex-1 flex flex-col bg-surface">
        <div className="lg:hidden flex items-center gap-2.5 px-8 pt-8">
          <OrbitMark />
          <span className="text-[14px] font-semibold text-ink tracking-[-0.01em]">Orbit</span>
        </div>

        <div className="flex-1 flex items-center justify-center px-8 py-12">
          <div className="w-full max-w-[340px]">
            <OrbitMark size="lg" />
            <h2 className="mt-5 text-[20px] font-semibold text-ink tracking-[-0.02em]">Sign in to Orbit</h2>
            <p className="mt-1.5 text-[13px] text-ink-3 leading-relaxed">
              One cost picture for engineering and purchasing.
            </p>

            <div className="mt-7 space-y-3">
              {error && (
                <p className="text-[12.5px] text-negative bg-negative-soft border border-negative-line rounded-md px-3 py-2">
                  {error}
                </p>
              )}
              <button
                onClick={handleGoogleSignIn}
                disabled={googleLoading}
                className="w-full h-9 flex items-center justify-center gap-2.5 px-3 bg-surface border border-line rounded-md text-ink text-[13px] font-medium shadow-xs hover:bg-canvas hover:border-line-strong active:bg-fill focus-visible:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/15 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {googleLoading ? <Loader2 className="size-4 animate-spin text-ink-3" /> : <GoogleIcon />}
                {googleLoading ? 'Redirecting to Google…' : 'Continue with Google'}
              </button>
            </div>

            <div className="mt-8 pt-5 border-t border-line">
              <p className="text-[11.5px] text-ink-4 leading-relaxed">
                By continuing, you agree to Orbit's{' '}
                <a href="#" className="text-ink-3 underline underline-offset-2 hover:text-ink transition-colors">
                  Terms of Service
                </a>{' '}
                and{' '}
                <a href="#" className="text-ink-3 underline underline-offset-2 hover:text-ink transition-colors">
                  Privacy Policy
                </a>
                .
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
