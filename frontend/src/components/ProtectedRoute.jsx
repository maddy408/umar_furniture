import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

export default function ProtectedRoute({ children, permission, role, disallowRole }) {
  const { isAuthenticated, user, can } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (disallowRole) {
    const disallowed = Array.isArray(disallowRole) ? disallowRole : [disallowRole];
    if (disallowed.includes(user?.role)) {
      return <Navigate to="/pos" replace />;
    }
  }

  if (role) {
    const allowedRoles = Array.isArray(role) ? role : [role];
    if (!allowedRoles.includes(user?.role)) {
      return (
        <div className="p-8 text-center space-y-2">
          <h2 className="text-lg font-bold text-red-600 dark:text-red-400">Access Denied</h2>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A3B8]">
            You do not have permission to view this page.
          </p>
        </div>
      );
    }
  }

  if (permission) {
    const requiredPerms = Array.isArray(permission) ? permission : [permission];
    const hasAny = requiredPerms.some((p) => can(p));
    if (!hasAny) {
      return (
        <div className="p-8 text-center space-y-2">
          <h2 className="text-lg font-bold text-red-600 dark:text-red-400">Access Denied</h2>
          <p className="text-xs text-[#5A6B82] dark:text-[#94A3B8]">
            You do not have permission to view this page.
          </p>
        </div>
      );
    }
  }

  return children;
}
