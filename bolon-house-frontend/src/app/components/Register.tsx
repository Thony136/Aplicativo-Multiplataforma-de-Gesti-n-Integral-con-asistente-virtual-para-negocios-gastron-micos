import { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router';
import { Eye, EyeOff, AlertCircle, Leaf } from 'lucide-react';
import { useAuth, UserRole } from '../context/AppContext';
import LogoCVClaro from '../../imports/LogoCV_Claro.png';
import LogoCVOscuro from '../../imports/LogoCV_Oscuro.png';
import { useTheme } from '../context/ThemeContext';

export function Register() {
  const { register, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '', role: 'employee' as UserRole });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  const update = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) { setError('Por favor ingresa tu nombre'); return; }
    if (form.password.length < 6) { setError('La contraseña debe tener al menos 6 caracteres'); return; }
    if (form.password !== form.confirm) { setError('Las contraseñas no coinciden'); return; }
    setLoading(true);
    const success = await register(form.name.trim(), form.email, form.password, form.role);
    if (success) {
      navigate('/dashboard');
    } else {
      setError('Este correo ya está registrado');
    }
    setLoading(false);
  };

  const inputStyle = {
    backgroundColor: 'var(--color-card-inner)',
    border: '1px solid var(--color-border)',
    color: 'var(--color-text)',
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) =>
    (e.target.style.borderColor = 'var(--color-accent)');
  const handleBlur = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) =>
    (e.target.style.borderColor = 'var(--color-border)');

  return (
    <div className="min-h-screen flex items-center justify-center p-6" style={{ backgroundColor: 'var(--color-bg)' }}>
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <img src={logo} alt="Cavalero & Co. Logo" className="w-16 h-16 object-contain mb-3" />
          <h1 className="text-2xl font-bold" style={{ color: 'var(--color-text)' }}>Cavalero & Co.</h1>
          <p className="text-sm" style={{ color: 'var(--color-accent)' }}>Servicio, Atención y Gestión</p>
        </div>

        <div className="rounded-3xl p-8 shadow-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
          <div className="flex items-center gap-2 mb-1">
            <Leaf className="w-4 h-4" style={{ color: 'var(--color-accent)' }} />
            <p className="text-xs font-medium" style={{ color: 'var(--color-accent)' }}>ÚNETE AL EQUIPO</p>
          </div>
          <h2 className="text-2xl font-bold mb-6" style={{ color: 'var(--color-text)' }}>Crear Cuenta</h2>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Nombre completo</label>
              <input
                type="text"
                value={form.name}
                onChange={update('name')}
                placeholder="Tu nombre completo"
                required
                className="w-full px-4 py-3 rounded-xl outline-none transition-all"
                style={inputStyle}
                onFocus={handleFocus}
                onBlur={handleBlur}
              />
            </div>

            <div>
              <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Correo electrónico</label>
              <input
                type="email"
                value={form.email}
                onChange={update('email')}
                placeholder="correo@ejemplo.com"
                required
                className="w-full px-4 py-3 rounded-xl outline-none transition-all"
                style={inputStyle}
                onFocus={handleFocus}
                onBlur={handleBlur}
              />
            </div>

            <div>
              <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Contraseña</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={update('password')}
                  placeholder="Mínimo 6 caracteres"
                  required
                  className="w-full px-4 py-3 pr-12 rounded-xl outline-none transition-all"
                  style={inputStyle}
                  onFocus={handleFocus}
                  onBlur={handleBlur}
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

            <div>
              <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Confirmar contraseña</label>
              <input
                type="password"
                value={form.confirm}
                onChange={update('confirm')}
                placeholder="Repite tu contraseña"
                required
                className="w-full px-4 py-3 rounded-xl outline-none transition-all"
                style={inputStyle}
                onFocus={handleFocus}
                onBlur={handleBlur}
              />
            </div>

            <div>
              <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Rol en el local</label>
              <select
                value={form.role}
                onChange={update('role')}
                className="w-full px-4 py-3 rounded-xl outline-none transition-all appearance-none cursor-pointer"
                style={inputStyle}
                onFocus={handleFocus}
                onBlur={handleBlur}
              >
                <option value="employee">Mesero</option>
                <option value="cajero">Cajero</option>
                <option value="cocina">Cocina</option>
                <option value="admin">Administrador</option>
              </select>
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
              {loading ? 'Creando cuenta...' : 'Crear Cuenta'}
            </button>
          </form>

          <p className="text-sm text-center mt-5" style={{ color: 'var(--color-text-muted)' }}>
            ¿Ya tienes cuenta?{' '}
            <Link to="/login" style={{ color: 'var(--color-accent)' }} className="font-medium hover:opacity-80 transition-opacity">
              Inicia sesión
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}