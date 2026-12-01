import { useEffect, useState } from 'react';
import {
  Users, Plus, Trash2, Shield, UserCheck, Eye, EyeOff, AlertCircle, X, Wallet, ChefHat, ClipboardList,
} from 'lucide-react';
import { useAuth, UserRole } from '../context/AppContext';
import { api } from '../services/api';
import { cedulaValida } from '../utils/cedula';

const ROLE_CONFIG: Record<UserRole, { label: string; color: string }> = {
  admin:    { label: 'Administrador', color: '#E9C040' },
  employee: { label: 'Mesero',        color: '#76BC43' },
  cajero:   { label: 'Cajero',        color: '#60a5fa' },
  cocina:   { label: 'Cocina',        color: '#f97316' },
};

// ---------- Datos del empleado ----------
type EmpleadoForm = {
  cedula: string;
  nombres: string;
  apellidos: string;
  fechaNacimiento: string;
  telefono: string;
  direccion: string;
  contactoEmergenciaNombre: string;
  contactoEmergenciaTelefono: string;
  cargo: string;
  fechaIngreso: string;
  tipoContrato: string;
  turno: string;
  activo: boolean;
  fechaSalida: string;
  afiliado: boolean;
  numeroAfiliacion: string;
  fechaAfiliacion: string;
};

const emptyEmpleado: EmpleadoForm = {
  cedula: '', nombres: '', apellidos: '', fechaNacimiento: '', telefono: '', direccion: '',
  contactoEmergenciaNombre: '', contactoEmergenciaTelefono: '', cargo: '', fechaIngreso: '',
  tipoContrato: '', turno: '', activo: true, fechaSalida: '', afiliado: false,
  numeroAfiliacion: '', fechaAfiliacion: '',
};

const fechaCorta = (v?: string) => (v ? String(v).slice(0, 10) : '');

// Teléfono de Ecuador: celular (10 dígitos, empieza con 09) o fijo (9 dígitos, 0 + 2 a 7)
const telefonoValido = (t: string) => /^09\d{8}$/.test(t) || /^0[2-7]\d{7}$/.test(t);
const MSG_TELEFONO = 'Celular: 10 dígitos (09...). Fijo: 9 dígitos (02... a 07...)';

// Convierte la respuesta del backend al formulario.
const empleadoAForm = (e: any): EmpleadoForm => ({
  cedula: e.cedula ?? '',
  nombres: e.nombres ?? '',
  apellidos: e.apellidos ?? '',
  fechaNacimiento: fechaCorta(e.fechaNacimiento),
  telefono: e.telefono ?? '',
  direccion: e.direccion ?? '',
  contactoEmergenciaNombre: e.contactoEmergenciaNombre ?? '',
  contactoEmergenciaTelefono: e.contactoEmergenciaTelefono ?? '',
  cargo: e.cargo ?? '',
  fechaIngreso: fechaCorta(e.fechaIngreso),
  tipoContrato: e.tipoContrato ?? '',
  turno: e.turno ?? '',
  activo: e.activo ?? true,
  fechaSalida: fechaCorta(e.fechaSalida),
  afiliado: e.afiliado ?? false,
  numeroAfiliacion: e.numeroAfiliacion ?? '',
  fechaAfiliacion: fechaCorta(e.fechaAfiliacion),
});

// Valida los datos del empleado; devuelve el mensaje de error o '' si todo está bien.
const validarEmpleado = (f: EmpleadoForm): string => {
  if (!cedulaValida(f.cedula.trim())) return 'La cédula no es válida (10 dígitos, formato ecuatoriano)';
  if (!f.nombres.trim() || !f.apellidos.trim()) return 'Los nombres y apellidos son obligatorios';
  if (f.telefono && !telefonoValido(f.telefono)) return `El teléfono no es válido. ${MSG_TELEFONO}`;
  if (f.contactoEmergenciaTelefono && !telefonoValido(f.contactoEmergenciaTelefono)) return `El teléfono del contacto de emergencia no es válido. ${MSG_TELEFONO}`;
  if (!f.fechaIngreso) return 'La fecha de ingreso es obligatoria';
  if (f.fechaSalida && f.fechaSalida < f.fechaIngreso) return 'La fecha de salida no puede ser anterior al ingreso';
  if (f.afiliado && !f.numeroAfiliacion.trim()) return 'Ingresa el número de afiliación';
  return '';
};

const inputStyle = {
  backgroundColor: 'var(--color-card-inner)',
  border: '1px solid var(--color-border)',
  color: 'var(--color-text)',
};
const onFocus = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => (e.target.style.borderColor = 'var(--color-accent)');
const onBlur  = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => (e.target.style.borderColor = 'var(--color-border)');
const inputClass = 'w-full px-4 py-2.5 rounded-xl text-sm outline-none transition-all';

function Campo({ label, children, error }: { label: string; children: React.ReactNode; error?: string }) {
  return (
    <div>
      <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>{label}</label>
      {children}
      {error && <p className="text-xs mt-1" style={{ color: 'var(--color-error)' }}>{error}</p>}
    </div>
  );
}

function Seccion({ titulo }: { titulo: string }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-wide pt-2" style={{ color: 'var(--color-accent)' }}>
      {titulo}
    </p>
  );
}

// Campos de datos del empleado (se usan al crear un usuario y en la ficha).
function EmpleadoCampos({
  form, setForm, mostrarNombres = true,
}: {
  form: EmpleadoForm;
  setForm: React.Dispatch<React.SetStateAction<EmpleadoForm>>;
  mostrarNombres?: boolean;
}) {
  // El aviso de error aparece cuando el usuario sale del campo, no mientras escribe
  const [tocado, setTocado] = useState({ telefono: false, emergencia: false });

  const set = (campo: keyof EmpleadoForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [campo]: e.target.value }));
  const setBool = (campo: 'activo' | 'afiliado') =>
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm(f => ({ ...f, [campo]: e.target.checked }));

  return (
    <>
      <Seccion titulo="Datos personales" />
      <div className="grid sm:grid-cols-2 gap-4">
        {mostrarNombres && (
          <>
            <Campo label="Nombres *">
              <input type="text" value={form.nombres} onChange={set('nombres')} required
                className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
            </Campo>
            <Campo label="Apellidos *">
              <input type="text" value={form.apellidos} onChange={set('apellidos')} required
                className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
            </Campo>
          </>
        )}
        <Campo label="Cédula *">
          <input type="text" inputMode="numeric" maxLength={10} value={form.cedula}
            onChange={e => setForm(f => ({ ...f, cedula: e.target.value.replace(/\D/g, '') }))}
            placeholder="10 dígitos" required
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Fecha de nacimiento">
          <input type="date" value={form.fechaNacimiento} onChange={set('fechaNacimiento')}
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Teléfono" error={tocado.telefono && form.telefono && !telefonoValido(form.telefono) ? MSG_TELEFONO : undefined}>
          <input type="tel" inputMode="numeric" maxLength={10} value={form.telefono}
            onChange={e => setForm(f => ({ ...f, telefono: e.target.value.replace(/\D/g, '') }))}
            placeholder="0999999999"
            className={inputClass} style={inputStyle} onFocus={onFocus}
            onBlur={e => { onBlur(e); setTocado(t => ({ ...t, telefono: true })); }} />
        </Campo>
        <Campo label="Dirección">
          <input type="text" value={form.direccion} onChange={set('direccion')}
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
      </div>

      <Seccion titulo="Contacto de emergencia" />
      <div className="grid sm:grid-cols-2 gap-4">
        <Campo label="Nombre">
          <input type="text" value={form.contactoEmergenciaNombre} onChange={set('contactoEmergenciaNombre')}
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Teléfono" error={tocado.emergencia && form.contactoEmergenciaTelefono && !telefonoValido(form.contactoEmergenciaTelefono) ? MSG_TELEFONO : undefined}>
          <input type="tel" inputMode="numeric" maxLength={10} value={form.contactoEmergenciaTelefono}
            onChange={e => setForm(f => ({ ...f, contactoEmergenciaTelefono: e.target.value.replace(/\D/g, '') }))}
            placeholder="0999999999"
            className={inputClass} style={inputStyle} onFocus={onFocus}
            onBlur={e => { onBlur(e); setTocado(t => ({ ...t, emergencia: true })); }} />
        </Campo>
      </div>

      <Seccion titulo="Datos laborales" />
      <div className="grid sm:grid-cols-2 gap-4">
        <Campo label="Cargo">
          <input type="text" value={form.cargo} onChange={set('cargo')} placeholder="Ej. Cajera"
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Fecha de ingreso *">
          <input type="date" value={form.fechaIngreso} onChange={set('fechaIngreso')} required
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Tipo de contrato">
          <input type="text" value={form.tipoContrato} onChange={set('tipoContrato')}
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Turno">
          <input type="text" value={form.turno} onChange={set('turno')} placeholder="Ej. Mañana"
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <Campo label="Fecha de salida">
          <input type="date" value={form.fechaSalida} onChange={set('fechaSalida')}
            className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
        </Campo>
        <label className="flex items-center gap-2 text-sm self-end pb-2.5" style={{ color: 'var(--color-text)' }}>
          <input type="checkbox" checked={form.activo} onChange={setBool('activo')} />
          Empleado activo
        </label>
      </div>

      <Seccion titulo="Afiliación" />
      <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-text)' }}>
        <input type="checkbox" checked={form.afiliado} onChange={setBool('afiliado')} />
        Está afiliado
      </label>
      {form.afiliado && (
        <div className="grid sm:grid-cols-2 gap-4">
          <Campo label="Número de afiliación *">
            <input type="text" value={form.numeroAfiliacion} onChange={set('numeroAfiliacion')}
              className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
          </Campo>
          <Campo label="Fecha de afiliación">
            <input type="date" value={form.fechaAfiliacion} onChange={set('fechaAfiliacion')}
              className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
          </Campo>
        </div>
      )}
    </>
  );
}

function ErrorBox({ texto }: { texto: string }) {
  return (
    <div className="flex items-center gap-2 text-sm px-3 py-2.5 rounded-xl"
      style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>
      <AlertCircle className="w-4 h-4 shrink-0" />{texto}
    </div>
  );
}

// ---------- Pantalla principal ----------
type NewUserForm = { email: string; password: string; role: UserRole };
const emptyForm: NewUserForm = { email: '', password: '', role: 'employee' };

export function ManageUsers() {
  const { user: currentUser, users, addUser, updateUserRole, deleteUser } = useAuth();

  // Crear usuario
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState<NewUserForm>(emptyForm);
  const [empForm, setEmpForm] = useState<EmpleadoForm>(emptyEmpleado);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // Ficha de empleado de un usuario existente
  const [fichaUser, setFichaUser] = useState<{ id: string; name: string } | null>(null);
  const [fichaForm, setFichaForm] = useState<EmpleadoForm>(emptyEmpleado);
  const [fichaError, setFichaError] = useState('');
  const [fichaLoading, setFichaLoading] = useState(false);

  // Ids de usuarios que ya tienen ficha de empleado
  const [conFicha, setConFicha] = useState<Set<string>>(new Set());

  const cargarFichas = async () => {
    try {
      const lista = await api.listarEmpleados();
      setConFicha(new Set((Array.isArray(lista) ? lista : []).map((e: any) => String(e.usuario))));
    } catch {
      /* si falla, simplemente no se muestran las marcas */
    }
  };
  useEffect(() => { cargarFichas(); }, [users.length]);

  const update = (field: keyof NewUserForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm(f => ({ ...f, [field]: e.target.value }));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 6) { setError('La contraseña debe tener mínimo 6 caracteres'); return; }
    const errEmp = validarEmpleado(empForm);
    if (errEmp) { setError(errEmp); return; }

    setLoading(true);
    try {
      // 1) Comprobar que la cédula no esté repetida, antes de crear el usuario
      const lista = await api.listarEmpleados();
      const repetida = (Array.isArray(lista) ? lista : []).some((x: any) => x.cedula === empForm.cedula.trim());
      if (repetida) { setError('Esa cédula ya está registrada en otro empleado'); return; }

      // 2) Crear el usuario con el nombre completo
      const nombreCompleto = `${empForm.nombres.trim()} ${empForm.apellidos.trim()}`;
      const ok = await addUser(nombreCompleto, form.email, form.password, form.role);
      if (!ok) { setError('Este correo ya está registrado'); return; }

      // 3) Buscar el usuario recién creado y guardar sus datos de empleado
      const res = await api.listarUsuarios();
      const lu: any[] = Array.isArray(res) ? res : (res.usuarios ?? []);
      const creado = lu.find(u => String(u.email).toLowerCase() === form.email.toLowerCase());
      const idNuevo = creado?._id ?? creado?.id;
      if (!idNuevo) {
        setError('El usuario se creó, pero no se pudo guardar su ficha. Complétala con el botón "Ficha".');
        return;
      }
      try {
        await api.guardarEmpleado(String(idNuevo), { ...empForm, cedula: empForm.cedula.trim() });
      } catch (err: any) {
        setError(`El usuario se creó, pero no se guardó su ficha: ${err.message}. Complétala con el botón "Ficha".`);
        cargarFichas();
        return;
      }
      setShowModal(false);
      setForm(emptyForm);
      setEmpForm(emptyEmpleado);
      cargarFichas();
    } catch (err: any) {
      setError(err.message || 'No se pudo crear el usuario');
    } finally {
      setLoading(false);
    }
  };

  const abrirFicha = async (u: { id: string; name: string }) => {
    setFichaUser(u);
    setFichaError('');
    setFichaLoading(true);
    // Si el usuario no tiene ficha, se prellenan nombres y apellidos desde su nombre
    const partes = u.name.trim().split(' ');
    const base: EmpleadoForm = { ...emptyEmpleado, nombres: partes[0] ?? '', apellidos: partes.slice(1).join(' ') };
    setFichaForm(base);
    try {
      const e = await api.obtenerEmpleado(u.id);
      setFichaForm(empleadoAForm(e));
    } catch {
      /* 404: aún no tiene ficha; se queda el formulario prellenado */
    } finally {
      setFichaLoading(false);
    }
  };

  const guardarFicha = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fichaUser) return;
    setFichaError('');
    const errEmp = validarEmpleado(fichaForm);
    if (errEmp) { setFichaError(errEmp); return; }
    setFichaLoading(true);
    try {
      await api.guardarEmpleado(fichaUser.id, { ...fichaForm, cedula: fichaForm.cedula.trim() });
      setFichaUser(null);
      cargarFichas();
    } catch (err: any) {
      setFichaError(err.message || 'No se pudo guardar la ficha');
    } finally {
      setFichaLoading(false);
    }
  };

  const handleDelete = (id: string) => {
    if (deleteConfirm === id) { deleteUser(id); setDeleteConfirm(null); }
    else { setDeleteConfirm(id); setTimeout(() => setDeleteConfirm(null), 3000); }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
            <Users className="w-6 h-6" style={{ color: '#E9C040' }} />
            Gestión de Usuarios
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{users.length} usuarios registrados</p>
        </div>
        <button
          onClick={() => { setShowModal(true); setForm(emptyForm); setEmpForm(emptyEmpleado); setError(''); }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-90 self-start sm:self-auto"
          style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
        >
          <Plus className="w-4 h-4" /> Nuevo Usuario
        </button>
      </div>

      {/* Users Table */}
      <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                {['Usuario', 'Correo', 'Rol', 'Acciones'].map(h => (
                  <th key={h} className="px-5 py-4 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map(u => {
                const roleCfg = ROLE_CONFIG[u.role];
                const isSelf = u.id === currentUser?.id;
                const tieneFicha = conFicha.has(String(u.id));
                return (
                  <tr key={u.id} className="transition-colors" style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-bold text-sm"
                          style={{ backgroundColor: `${roleCfg.color}20`, color: roleCfg.color }}
                        >
                          {u.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="font-medium text-sm" style={{ color: 'var(--color-text)' }}>{u.name}</p>
                          {isSelf && <p className="text-xs" style={{ color: 'var(--color-accent)' }}>Tú</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm" style={{ color: 'var(--color-text-muted)' }}>{u.email}</td>
                    <td className="px-5 py-4">
                      {isSelf ? (
                        <span
                          className="px-3 py-1 rounded-full text-xs font-medium"
                          style={{ backgroundColor: `${roleCfg.color}20`, color: roleCfg.color }}
                        >
                          {roleCfg.label}
                        </span>
                      ) : (
                        <select
                          value={u.role}
                          onChange={e => updateUserRole(u.id, e.target.value as UserRole)}
                          className="px-3 py-1.5 rounded-xl text-xs font-medium outline-none cursor-pointer transition-all"
                          style={{ backgroundColor: `${roleCfg.color}20`, color: roleCfg.color, border: `1px solid ${roleCfg.color}40` }}
                        >
                          <option value="employee">Mesero</option>
                          <option value="cajero">Cajero</option>
                          <option value="cocina">Cocina</option>
                          <option value="admin">Administrador</option>
                        </select>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => abrirFicha({ id: u.id, name: u.name })}
                          className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-xs font-medium transition-all hover:opacity-80"
                          style={{
                            backgroundColor: tieneFicha
                              ? 'color-mix(in srgb, var(--color-success) 15%, transparent)'
                              : 'color-mix(in srgb, var(--color-warning) 15%, transparent)',
                            color: tieneFicha ? 'var(--color-success)' : 'var(--color-warning)',
                          }}
                          title={tieneFicha ? 'Ver o editar datos del empleado' : 'Completar datos del empleado'}
                        >
                          <ClipboardList className="w-4 h-4" />
                          {tieneFicha ? 'Ficha' : 'Completar'}
                        </button>
                        {!isSelf && (
                          <button
                            onClick={() => handleDelete(u.id)}
                            className="w-8 h-8 rounded-lg flex items-center justify-center transition-all"
                            style={deleteConfirm === u.id
                              ? { backgroundColor: 'var(--color-error)', transform: 'scale(1.05)' }
                              : { backgroundColor: 'transparent' }
                            }
                            title={deleteConfirm === u.id ? 'Confirmar eliminación' : 'Eliminar usuario'}
                          >
                            <Trash2 className="w-4 h-4" style={{ color: deleteConfirm === u.id ? '#ffffff' : 'var(--color-error)' }} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Role Legend */}
      <div className="grid sm:grid-cols-2 gap-3">
        {[
          { role: 'admin' as UserRole, icon: Shield, desc: 'Acceso completo: usuarios, productos y reportes.' },
          { role: 'employee' as UserRole, icon: UserCheck, desc: 'Gestiona las mesas y envía órdenes.' },
          { role: 'cajero' as UserRole, icon: Wallet, desc: 'Cobra órdenes, ve el dashboard y cierra la caja.' },
          { role: 'cocina' as UserRole, icon: ChefHat, desc: 'Ve las órdenes entrantes y actualiza su preparación.' },
        ].map(({ role, icon: Icon, desc }) => {
          const cfg = ROLE_CONFIG[role];
          return (
            <div key={role} className="rounded-xl p-4 flex gap-3" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
              <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: `${cfg.color}20` }}>
                <Icon className="w-5 h-5" style={{ color: cfg.color }} />
              </div>
              <div>
                <p className="font-medium text-sm" style={{ color: 'var(--color-text)' }}>{cfg.label}</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{desc}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal: Nuevo usuario + datos del empleado */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowModal(false)} />
          <div className="relative z-10 rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-lg" style={{ color: 'var(--color-text)' }}>Nuevo Usuario</h3>
              <button onClick={() => setShowModal(false)} className="transition-colors hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAdd} className="space-y-4">
              <Seccion titulo="Acceso al sistema" />
              <div className="grid sm:grid-cols-2 gap-4">
                <Campo label="Correo electrónico *">
                  <input type="email" value={form.email} onChange={update('email')} placeholder="correo@ejemplo.com"
                    required className={inputClass} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
                </Campo>
                <Campo label="Rol *">
                  <select value={form.role} onChange={update('role')}
                    className={`${inputClass} appearance-none cursor-pointer`}
                    style={inputStyle} onFocus={onFocus} onBlur={onBlur}>
                    <option value="employee">Mesero</option>
                    <option value="cajero">Cajero</option>
                    <option value="cocina">Cocina</option>
                    <option value="admin">Administrador</option>
                  </select>
                </Campo>
                <div className="sm:col-span-2">
                  <Campo label="Contraseña *">
                    <div className="relative">
                      <input type={showPw ? 'text' : 'password'} value={form.password} onChange={update('password')}
                        placeholder="Mínimo 6 caracteres" required
                        className={`${inputClass} pr-10`} style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
                      <button type="button" onClick={() => setShowPw(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                        {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </Campo>
                </div>
              </div>

              <EmpleadoCampos form={empForm} setForm={setEmpForm} />

              {error && <ErrorBox texto={error} />}

              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setShowModal(false)}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-80"
                  style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}>
                  Cancelar
                </button>
                <button type="submit" disabled={loading}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}>
                  {loading ? 'Guardando...' : 'Crear Usuario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: ficha de empleado de un usuario existente */}
      {fichaUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setFichaUser(null)} />
          <div className="relative z-10 rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-bold text-lg" style={{ color: 'var(--color-text)' }}>Ficha del empleado</h3>
                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{fichaUser.name}</p>
              </div>
              <button onClick={() => setFichaUser(null)} className="transition-colors hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={guardarFicha} className="space-y-4">
              <EmpleadoCampos form={fichaForm} setForm={setFichaForm} />

              {fichaError && <ErrorBox texto={fichaError} />}

              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setFichaUser(null)}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-80"
                  style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}>
                  Cancelar
                </button>
                <button type="submit" disabled={fichaLoading}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}>
                  {fichaLoading ? 'Guardando...' : 'Guardar ficha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}