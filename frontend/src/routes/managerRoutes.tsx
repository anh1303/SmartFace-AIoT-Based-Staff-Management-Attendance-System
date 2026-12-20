import { lazy } from 'react';
import { RouteObject, Navigate } from 'react-router-dom';
import { AuthGuard } from './guards/AuthGuard';

const AppLayout = lazy(() =>
  import('../components/layout/AppLayout').then(module => ({ default: module.AppLayout }))
);

const ManagerDashboard = lazy(() =>
  import('../pages/manager/ManagerDashboard').then(module => ({ default: module.ManagerDashboard }))
);
const ManagerEmployeeList = lazy(() =>
  import('../pages/manager/ManagerEmployeeList').then(module => ({ default: module.ManagerEmployeeList }))
);
const ManagerSchedule = lazy(() =>
  import('../pages/manager/ManagerSchedule').then(module => ({ default: module.ManagerSchedule }))
);
const ManagerAttendanceMonitor = lazy(() =>
  import('../pages/manager/ManagerAttendanceMonitor').then(module => ({ default: module.ManagerAttendanceMonitor }))
);
const ManagerReports = lazy(() =>
  import('../pages/manager/ManagerReports').then(module => ({ default: module.ManagerReports }))
);
const ManagerPayroll = lazy(() =>
  import('../pages/manager/ManagerPayroll').then(module => ({ default: module.ManagerPayroll }))
);
const ManagerBiometrics = lazy(() =>
  import('../pages/manager/ManagerBiometrics').then(module => ({ default: module.ManagerBiometrics }))
);
const ManagerEmployeeDetail = lazy(() =>
  import('../pages/manager/ManagerEmployeeDetail').then(module => ({ default: module.ManagerEmployeeDetail }))
);

const ManagerEventHistory = lazy(() => import('../pages/manager/ManagerEventHistory').then(m => ({ default: m.ManagerEventHistory })));
const ManagerDevices = lazy(() => import('../pages/manager/ManagerDevices').then(m => ({default:m.ManagerDevices})));

export const managerRoutes: RouteObject = {
  path: '/app/manager',
  element: (
    <AuthGuard allowedRoles={['admin', 'manager']}>
      <AppLayout />
    </AuthGuard>
  ),
  children: [
    { index: true, element: <Navigate to="/app/manager/dashboard" replace /> },
    { path: 'dashboard', element: <ManagerDashboard /> },
    { path: 'employees', element: <ManagerEmployeeList /> },
    { path: 'employees/:id', element: <ManagerEmployeeDetail /> },
    { path: 'employee-detail', element: <ManagerEmployeeDetail /> },
    { path: 'employee-detail/:id', element: <ManagerEmployeeDetail /> },
    { path: 'schedule', element: <ManagerSchedule /> },
    { path: 'attendance', element: <ManagerAttendanceMonitor /> },
    { path: 'biometrics', element: <ManagerBiometrics /> },
    { path: 'reports', element: <ManagerReports /> },
    { path: 'payroll', element: <ManagerPayroll /> },
    { path: 'event-history', element: <AuthGuard allowedRoles={['admin']}><ManagerEventHistory /></AuthGuard> },
    { path: 'devices', element: <ManagerDevices /> },
    { path: 'devices/:id', element: <ManagerDevices /> },
  ],
};
