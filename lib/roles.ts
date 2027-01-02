/** Staff only. A retailer is never a UserRole, so every staff page and API refuses one. */
export type UserRole = 'super_admin' | 'gateway_admin' | 'admin';
export type AccountRole = UserRole | 'retailer';

export const isUserRole = (role: unknown): role is UserRole => role === 'super_admin' || role === 'gateway_admin' || role === 'admin';

export const roleLabels: Record<AccountRole, string> = { super_admin: 'Super Admin', gateway_admin: 'Gateway Admin', admin: 'Admin', retailer: 'Retailer' };

/** Each account's own control panel, opened after sign-in. */
export const controlPanels: Record<AccountRole, string> = { super_admin: '/super-admin', gateway_admin: '/gateway-admin', admin: '/admin', retailer: '/retailers' };

/** Which accounts each role can create. The server checks this list; the pages use it to show forms. */
export const creatableRoles: Record<UserRole, AccountRole[]> = { super_admin: ['retailer', 'admin', 'gateway_admin'], gateway_admin: ['retailer', 'admin'], admin: ['retailer'] };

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
export const accountRoleFromMetadata = (metadata?: Record<string, unknown>): AccountRole | null => metadata?.role === 'retailer' ? 'retailer' : roleFromMetadata(metadata);
export const metadataForRole = (role: AccountRole) => role === 'gateway_admin' ? { role: 'admin', gateway: true } : { role };
