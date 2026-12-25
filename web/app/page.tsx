'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import AuthGate, { useSession } from '@/components/AuthGate';
import { canOpen } from '@/lib/roles.mjs';

/** Opens the first area this account can use. */
function Start() {
  const { level } = useSession();
  const router = useRouter();
  useEffect(() => {
    router.replace(canOpen(level, 'review') ? '/review' : canOpen(level, 'collector') ? '/collect' : '/my-observations');
  }, [level, router]);
  return null;
}
export default function Home() {
  return (
    <AuthGate>
      <Start />
    </AuthGate>
  );
}
