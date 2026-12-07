import { AuthenticateWithRedirectCallback } from '@clerk/clerk-react';
import { Loader2 } from 'lucide-react';

export function SsoCallbackPage() {
  return (
    <div className="w-full min-h-screen flex items-center justify-center gap-2 bg-canvas text-[12.5px] text-ink-3">
      <Loader2 className="size-3.5 animate-spin" />
      Signing you in
      <AuthenticateWithRedirectCallback />
    </div>
  );
}
