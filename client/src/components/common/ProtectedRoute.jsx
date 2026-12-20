import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { LoadingSkeleton } from '../ui/StateDisplay';

export default function ProtectedRoute({ allowedRoles, allowedCapabilities }) {
  const { isAuthenticated, organization, role, capabilities = [], loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-8 max-w-4xl mx-auto">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!organization) {
    return <Navigate to="/setup-organization" replace />;
  }

  const roleOk = allowedRoles ? allowedRoles.includes(role) : false;
  const capOk = allowedCapabilities
    ? allowedCapabilities.some((cap) => capabilities.includes(cap))
    : false;

  if ((allowedRoles || allowedCapabilities) && !roleOk && !capOk) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
