import { lazy } from 'react';

export const LazyAdminShellLayout = lazy(async () => {
  const mod = await import('@/layouts/AdminShellLayout');
  return { default: mod.AdminShellLayout };
});

export const LazyAdminLoginPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminLoginPage };
});

export const LazyAdminDashboardPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminDashboardPage };
});

export const LazyAdminEventPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminEventPage };
});

export const LazyAdminBuilderPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminBuilderPage };
});

export const LazyAdminTeamsPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminTeamsPage };
});

export const LazyAdminGradingPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminGradingPage };
});

export const LazyAdminScoresPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminScoresPage };
});

export const LazyAdminAuditPage = lazy(async () => {
  const mod = await import('@/features/admin');
  return { default: mod.AdminAuditPage };
});
