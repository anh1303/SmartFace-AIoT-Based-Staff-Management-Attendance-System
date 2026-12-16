import React from 'react';
import { ToastProvider } from './ToastContext';
import { AuthProvider } from '@/features/auth';
import { NotificationProvider } from '@/features/notifications';

/**
 * Root providers shared across public and authenticated routes.
 * Authenticated domain providers (Operations/Employee/Shift/Attendance/Payroll)
 * are mounted inside lazy-loaded AppLayout so public routes (/, /login, /policies)
 * do not download socket.io-client or domain state chunks on initial load.
 */
export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <NotificationProvider>
    <ToastProvider>
      <AuthProvider>{children}</AuthProvider>
    </ToastProvider>
  </NotificationProvider>
);
