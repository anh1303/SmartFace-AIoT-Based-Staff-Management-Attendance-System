import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth';

interface PublicGuardProps {
  children?: React.ReactNode;
}

/**
 * PublicGuard redirects authenticated users visiting public-only routes (such as /login)
 * to their respective dashboards. Guests are rendered immediately without a blocking
 * loading screen while background session verification runs, keeping /login LCP fast.
 */
export const PublicGuard: React.FC<PublicGuardProps> = ({ children }) => {
  const { currentUser } = useAuth();

  if (currentUser) {
    const isManagerOrAdmin =
      currentUser.role === 'admin' ||
      currentUser.role === 'manager' ||
      currentUser.role_name?.toUpperCase() === 'ADMIN' ||
      currentUser.role_name?.toUpperCase() === 'MANAGER' ||
      Boolean(currentUser.is_manager);

    const defaultDashboard =
      isManagerOrAdmin ? '/app/manager/dashboard' : '/app/employee/dashboard';

    return <Navigate to={defaultDashboard} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
};
