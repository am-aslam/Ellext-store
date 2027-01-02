import { redirect } from 'next/navigation';
import { getCurrentRetailer, getCurrentUser } from '@/lib/auth';
import { controlPanels } from '@/lib/roles';

/** Every retailer page calls this first. Staff go to their own panel and everyone else to sign-in. */
export async function requireRetailer() {
  const retailer = await getCurrentRetailer();
  if (retailer) return retailer;
  const staff = await getCurrentUser();
  redirect(staff ? controlPanels[staff.role] : '/sign-in?next=%2Fretailers');
}
