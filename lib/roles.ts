export type UserRole = 'super_admin' | 'gateway_admin' | 'admin';

export const isUserRole = (role: unknown): role is UserRole => role === 'super_admin' || role === 'gateway_admin' || role === 'admin';

export const roleLabels: Record<UserRole, string> = { super_admin: 'Super Admin', gateway_admin: 'Gateway Admin', admin: 'Admin' };

/** Super Admin and Gateway Admin open the same pages. Only the Super Admin can create Gateway Admins. */
export const hasFullAccess = (role: UserRole) => role === 'super_admin' || role === 'gateway_admin';

/**
 * A Gateway Admin is saved in Supabase as an Admin with a gateway mark, so the database rules accept it unchanged
 * and an older version of the app gives it Admin access, never Super Admin. Only the server key can change app_metadata.
 */
export function roleFromMetadata(metadata?: Record<string, unknown>): UserRole | null {
  if (metadata?.role === 'super_admin') return 'super_admin';
  if (metadata?.role !== 'admin') return null;
  return metadata.gateway === true ? 'gateway_admin' : 'admin';
}
export const metadataForRole = (role: UserRole) => role === 'gateway_admin' ? { role: 'admin', gateway: true } : { role };
