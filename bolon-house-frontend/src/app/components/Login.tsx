import { useState } from 'react';
import { useNavigate, Navigate } from 'react-router';
import { Eye, EyeOff, AlertCircle, Leaf } from 'lucide-react';
import { useAuth } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import LogoCVClaro from '../../imports/LogoCV_Claro.png';
import LogoCVOscuro from '../../imports/LogoCV_Oscuro.png';

export function Login() {
  const { login, isAuthenticated } = useAuth();
  const { theme } = useTheme();
  const logo = theme === 'dark' ? LogoCVOscuro : LogoCVClaro;
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const success = await login(email, password);
    if (success) {
      navigate('/dashboard');
    } else {
      setError('Correo o contraseña incorrectos');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-screen flex" style={{ backgroundColor: 'var(--color-bg)' }}>
      {/* Left panel with logo */}
      <div
        className="hidden lg:flex lg:w-1/2 flex-col items-center justify-center p-12 relative overflow-hidden"
        style={{ backgroundColor: 'var(--color-sidebar)' }}
      >
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full opacity-10" style={{ backgroundColor: 'var(--color-accent)' }} />
        <div className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full opacity-10" style={{ backgroundColor: 'var(--color-accent-2)' }} />
        <div className="relative z-10 flex flex-col items-center justify-center">
          <img src={logo} alt="Cavalero & Co. Logo" className="w-72 h-72 object-contain drop-shadow-2xl" />
          <h1 className="text-3xl font-bold mt-4" style={{ color: 'var(--color-text)' }}>Cavalero & Co.</h1>
          <p className="text-base" style={{ color: 'var(--color-accent)' }}>Servicio, Atención y Gestión</p>
        </div>
      </div>

      {/* Right: Login form */}
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          {/* Mobile logo */}
          <div className="flex flex-col items-center mb-8 lg:hidden">
            <img src={logo} alt="Cavalero & Co. Logo" className="w-24 h-24 object-contain mb-2" />
            <h1 className="text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Cavalero & Co.</h1>
            <p className="text-sm" style={{ color: 'var(--color-accent)' }}>Servicio, Atención y Gestión</p>
          </div>

          <div className="rounded-3xl p-8 shadow-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center gap-2 mb-1">
              <Leaf className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
              <p className="text-xs font-medium" style={{ color: 'var(--color-accent)' }}>BIENVENIDO DE VUELTA</p>
            </div>
            <h2 className="text-2xl font-bold mb-6" style={{ color: 'var(--color-text)' }}>Iniciar Sesión</h2>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Correo electrónico</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="correo@ejemplo.com"
                  required
                  className="w-full px-4 py-3 rounded-xl outline-none transition-all"
                  style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                  onFocus={e => (e.target.style.borderColor = 'var(--color-accent)')}
                  onBlur={e => (e.target.style.borderColor = 'var(--color-border)')}
                />
              </div>

              <div>
                <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Contraseña</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className="w-full px-4 py-3 pr-12 rounded-xl outline-none transition-all"
                    style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
                    onFocus={e => (e.target.style.borderColor = 'var(--color-accent)')}
                    onBlur={e => (e.target.style.borderColor = 'var(--color-border)')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors hover:opacity-70"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 text-sm px-3 py-2.5 rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-xl font-semibold transition-all duration-200 hover:opacity-90 disabled:opacity-50 mt-2"
                style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
              >
                {loading ? 'Ingresando...' : 'Ingresar'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}