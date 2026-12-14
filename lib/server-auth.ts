// Kanonická implementace guardů žije v lib/auth.ts (session, guardy, audit) a lib/rbac.ts (role a oprávnění).
// Tento modul zůstává kvůli zpětné kompatibilitě importů a odkazům v CLAUDE.md.
export {
  getSessionUser,
  requireUser,
  requireModulePermission,
  authErrorStatus,
  authErrorResponse,
  logAdminAction,
  logSystemAction,
  type AuthContext,
} from './auth';
export { hasModulePermission, type ModuleAccess, type Profile } from './rbac';
