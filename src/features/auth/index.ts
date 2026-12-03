export { AuthProvider, type AuthProviderProps } from './AuthContext';
export {
  isAdminUserRecord,
  useAuth,
  type AuthContextValue,
  type AuthLifecycleStatus,
} from './authContextStore';
export {
  RedirectIfAdminAuthenticated,
  RedirectIfAuthenticated,
  RequireAdminAuth,
  RequireTeamAuth,
} from './components/RouteGuards';
export { AuthCallbackPage, RegisterPage } from './pages/AuthPlaceholders';
