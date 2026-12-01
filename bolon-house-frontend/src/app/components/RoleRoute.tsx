import { Navigate } from 'react-router';
import { useAuth, UserRole } from '../context/AppContext';

type RoleRouteProps = {
  allowed: UserRole[];
  children: React.ReactNode;
};

export function RoleRoute({ allowed, children }: RoleRouteProps) {
  const { user } = useAuth();

  if (!user) return null; // Root ya se encarga de redirigir a /login si no hay sesión

  if (!allowed.includes(user.role)) {
    // Si no tiene permiso, lo mandamos a su pantalla principal según su rol
    const destino = user.role === 'employee' ? '/mesas'
      : user.role === 'cocina' ? '/orders'
      : '/dashboard';
    return <Navigate to={destino} replace />;
  }

  return <>{children}</>;
}