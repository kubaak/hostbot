import { Outlet } from 'react-router';
import { BrandLogo } from '@/components/BrandLogo';

/** Centered single column for signin and signup. */
export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <p className="mb-6 text-xl">
        <BrandLogo />
      </p>
      <main className="flex w-full max-w-sm flex-col gap-5 rounded-lg border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
        <Outlet />
      </main>
    </div>
  );
}
