/** Canonical owner email with exclusive Super Admin Audit Log access. */
export const SUPER_ADMIN_EMAIL = 'sardoru@gmail.com';

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}
