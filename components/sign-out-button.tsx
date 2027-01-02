'use client';

import { LogOut } from 'lucide-react';
import { signOut } from '@/lib/sign-out';

export function SignOutButton() {
  return <button type="button" className="app-button app-button-soft" onClick={signOut}><LogOut size={17} />Sign out</button>;
}
