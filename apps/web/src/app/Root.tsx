import { Outlet } from 'react-router';
import { SignedIn, SignedOut, RedirectToSignIn } from '@clerk/clerk-react';
import { AppSidebar } from './components/AppSidebar';
import { Toaster } from 'sonner';
import { LensProvider } from './lib/lens';

export default function Root() {
  return (
    <>
      <SignedIn>
        <LensProvider>
          <div className="w-full h-screen flex bg-canvas text-ink">
            <AppSidebar />
            <main className="flex-1 min-w-0 h-full flex overflow-hidden">
              <Outlet />
            </main>
            <Toaster
              position="bottom-right"
              toastOptions={{
                className: '!rounded-lg !border-line !shadow-md !text-[13px]',
              }}
            />
          </div>
        </LensProvider>
      </SignedIn>
      <SignedOut>
        <RedirectToSignIn />
      </SignedOut>
    </>
  );
}
