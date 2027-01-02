import type { ReactNode } from 'react';
import { StaffShell } from '@/components/staff-shell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Every staff page checks the login and role itself, because Next.js can load a page without running this layout again.
export default async function StaffLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return user ? <StaffShell user={{ name: user.name, email: user.email, role: user.role }}>{children}</StaffShell> : children;
}
