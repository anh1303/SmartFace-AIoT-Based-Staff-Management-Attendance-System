import { lazy } from 'react';
import { RouteObject } from 'react-router-dom';
import { PublicGuard } from './guards/PublicGuard';
import { LandingPage } from '../pages/public/LandingPage';
import { LoginPage } from '../pages/public/LoginPage';

const CompanyPolicyPage = lazy(() =>
  import('../pages/public/CompanyPolicyPage').then(m => ({ default: m.CompanyPolicyPage }))
);

export const publicRoutes: RouteObject[] = [
  { path: '/policies', element: <CompanyPolicyPage /> },
  {
    path: '/',
    element: <LandingPage />,
  },
  {
    path: '/login',
    element: (
      <PublicGuard>
        <LoginPage />
      </PublicGuard>
    ),
  },
];
