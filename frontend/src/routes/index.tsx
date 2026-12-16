import React, { Suspense } from 'react';
import { useRoutes, Link, RouteObject } from 'react-router-dom';
import { accountRoutes } from './accountRoutes';
import { publicRoutes } from './publicRoutes';
import { employeeRoutes } from './employeeRoutes';
import { staffRoutes } from './staffRoutes';
import { managerRoutes } from './managerRoutes';
import { LoadingScreen } from '../components/common/feedback/LoadingScreen';

export const routes: RouteObject[] = [
  ...publicRoutes,
  accountRoutes,
  employeeRoutes,
  staffRoutes,
  managerRoutes,
  {
    path: '*',
    element: <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-4 p-6">
      <h1 className="text-3xl font-bold">Không tìm thấy trang</h1>
      <p className="text-[var(--text-muted)]">Kiểm tra lại địa chỉ hoặc quay về trang chủ SmartFace.</p>
      <Link className="sf-button primary" to="/">Về trang chủ</Link>
    </main>,
  },
];

export const AppRoutes: React.FC = () => {
  const element = useRoutes(routes);

  return (
    <Suspense fallback={<LoadingScreen message="Đang tải giao diện..." subMessage="Khởi tạo tài nguyên..." />}>
      {element}
    </Suspense>
  );
};
