import { type ComponentType, createElement, Suspense } from 'react';
import { Outlet, type RouteObject } from 'react-router-dom';
import {
  LazyAdminAuditPage,
  LazyAdminBuilderPage,
  LazyAdminDashboardPage,
  LazyAdminEventPage,
  LazyAdminGradingPage,
  LazyAdminLoginPage,
  LazyAdminScoresPage,
  LazyAdminShellLayout,
  LazyAdminTeamsPage,
} from '@/app/lazyAdmin';
import { RouteErrorFallback } from '@/app/RouteErrorFallback';
import { LoadingState } from '@/components/feedback/LoadingState';
import { APP_ROUTES } from '@/config/routes';
import {
  AuthCallbackPage,
  AuthProvider,
  RedirectIfAdminAuthenticated,
  RedirectIfAuthenticated,
  RegisterPage,
  RequireAdminAuth,
  RequireTeamAuth,
} from '@/features/auth';
import {
  ChallengeViewPage,
  SubmissionsPage,
  TeamLevelDetailPage,
  TeamLevelsPage,
} from '@/features/escape-room';
import {
  EventOverviewPage,
  EventsDirectoryPage,
  HomePage,
  LeaderboardPage,
} from '@/features/public';
import { NotFoundPage } from '@/features/system/pages/NotFoundPage';
import {
  TeamActivitiesPage,
  TeamActivityDetailPage,
  TeamDashboardPage,
  TeamJoinPage,
  TeamLoginPage,
  TeamPeerVotingPage,
  TeamProfilePage,
  TeamSubmissionsPage,
} from '@/features/team';
import { AppShellLayout } from '@/layouts';

function withSuspense(Component: ComponentType, label = 'Loading console...') {
  return createElement(
    Suspense,
    { fallback: createElement(LoadingState, { label }) },
    createElement(Component),
  );
}

/**
 * Shared route object factory used by both `createBrowserRouter` in production
 * and `createMemoryRouter` in routing smoke tests.
 */
export function createAppRoutes(): Array<RouteObject> {
  return [
    {
      path: APP_ROUTES.home,
      element: createElement(AppShellLayout),
      errorElement: createElement(RouteErrorFallback),
      children: [
        { index: true, element: createElement(HomePage) },
        { path: 'events', element: createElement(EventsDirectoryPage) },
        { path: 'events/:eventSlug', element: createElement(EventOverviewPage) },
        { path: 'events/:eventSlug/leaderboard', element: createElement(LeaderboardPage) },
        {
          element: createElement(RedirectIfAuthenticated),
          children: [
            { path: 'auth/login', element: createElement(TeamLoginPage) },
            { path: 'team/login', element: createElement(TeamLoginPage) },
          ],
        },
        { path: 'auth/register', element: createElement(RegisterPage) },
        { path: 'auth/callback', element: createElement(AuthCallbackPage) },
        {
          element: createElement(RequireTeamAuth),
          children: [
            { path: 'team/dashboard', element: createElement(TeamDashboardPage) },
            { path: 'team/activities', element: createElement(TeamActivitiesPage) },
            { path: 'team/activities/:activityId', element: createElement(TeamActivityDetailPage) },
            { path: 'team/levels', element: createElement(TeamLevelsPage) },
            { path: 'team/level/:id', element: createElement(TeamLevelDetailPage) },
            { path: 'team/submissions', element: createElement(TeamSubmissionsPage) },
            { path: 'team/voting', element: createElement(TeamPeerVotingPage) },
            { path: 'team/profile', element: createElement(TeamProfilePage) },
            { path: 'events/:eventSlug/play', element: createElement(TeamLevelsPage) },
            {
              path: 'events/:eventSlug/play/levels/:levelId',
              element: createElement(TeamLevelDetailPage),
            },
          ],
        },
        { path: 'events/:eventSlug/join', element: createElement(TeamJoinPage) },
        {
          path: 'events/:eventSlug/play/challenges/:challengeId',
          element: createElement(ChallengeViewPage),
        },
        { path: 'events/:eventSlug/play/submissions', element: createElement(SubmissionsPage) },
        { path: '*', element: createElement(NotFoundPage) },
      ],
    },
    {
      path: 'admin',
      element: createElement(AuthProvider, {
        portal: 'admin',
        children: createElement(Outlet),
      }),
      errorElement: createElement(RouteErrorFallback),
      children: [
        {
          path: 'login',
          element: createElement(RedirectIfAdminAuthenticated),
          children: [
            {
              index: true,
              element: withSuspense(LazyAdminLoginPage, 'Loading Admin Sign In...'),
            },
          ],
        },
        {
          element: createElement(RequireAdminAuth),
          children: [
            {
              element: withSuspense(LazyAdminShellLayout, 'Loading admin shell...'),
              children: [
                { index: true, element: withSuspense(LazyAdminDashboardPage) },
                { path: 'events/:eventId', element: withSuspense(LazyAdminEventPage) },
                { path: 'events/:eventId/builder', element: withSuspense(LazyAdminBuilderPage) },
                { path: 'events/:eventId/teams', element: withSuspense(LazyAdminTeamsPage) },
                { path: 'events/:eventId/grading', element: withSuspense(LazyAdminGradingPage) },
                { path: 'events/:eventId/scores', element: withSuspense(LazyAdminScoresPage) },
                { path: 'events/:eventId/audit', element: withSuspense(LazyAdminAuditPage) },
              ],
            },
          ],
        },
      ],
    },
  ];
}
