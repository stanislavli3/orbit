import { SignUp } from '@clerk/clerk-react';

export function SignUpPage() {
  return (
    <div className="w-full min-h-screen flex flex-col items-center justify-center gap-6 bg-canvas px-6 py-10">
      <div className="flex items-center gap-2.5">
        <div className="size-7 rounded-md bg-ink flex items-center justify-center shrink-0">
          <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
            <circle cx="8" cy="8" r="5.25" fill="none" stroke="white" strokeWidth="1.6" />
            <circle cx="12.4" cy="4.2" r="1.9" fill="var(--brand)" stroke="var(--ink)" strokeWidth="0.8" />
          </svg>
        </div>
        <span className="text-[14px] font-semibold text-ink tracking-[-0.01em]">Orbit</span>
      </div>
      <SignUp routing="path" path="/sign-up" />
    </div>
  );
}
