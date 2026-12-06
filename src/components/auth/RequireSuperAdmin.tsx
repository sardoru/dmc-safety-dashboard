import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { homePathFor } from '../layout/nav';

/**
 * Strictly restricts owner-only routes (e.g., /audit) to the Super Admin
 * owner account (sardoru@gmail.com with admin role). Anyone else — including
 * regular administrators — is redirected back to their own workspace.
 */
export default function RequireSuperAdmin({ children }: { children: ReactNode }) {
  const { isSuperAdmin, role } = useAuth();
  if (!isSuperAdmin) {
    return <Navigate to={homePathFor(role)} replace />;
  }
  return <>{children}</>;
}
