import { useState, useMemo } from 'react';
import { Package, Plus, Trash2, Search, ToggleLeft, ToggleRight, X, AlertCircle, Pencil } from 'lucide-react';
import { useAdmin, ManagedProduct } from '../context/AdminContext';
import { menuCategories } from '../data/menu';

type ProductForm = {
  categoryId: string;
  name: string;
  description: string;
  price: string;
  appliesTax: boolean;
};

const emptyForm: ProductForm = {
  categoryId: menuCategories[0].id,
  name: '',
  description: '',
  price: '',
  appliesTax: true,
};

export function ManageProducts() {
  const { products, updateProductPrice, toggleProductAvailability, addProduct, updateProduct, deleteProduct } = useAdmin();
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null); // null = producto nuevo
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  const update = (field: 'categoryId' | 'name' | 'description' | 'price') =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm(f => ({ ...f, [field]: e.target.value }));

  const filtered = useMemo(() =>
    products
      .filter(p => activeCategory === 'all' || p.categoryId === activeCategory)
      .filter(p => !search ||
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.description.toLowerCase().includes(search.toLowerCase())
      ),
    [products, activeCategory, search]
  );

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm);
    setError('');
    setShowModal(true);
  };

  const openEdit = (p: ManagedProduct) => {
    setEditingId(p.id);
    setForm({
      categoryId: p.categoryId,
      name: p.name,
      description: p.description,
      price: String(p.price),
      appliesTax: p.appliesTax !== false,
    });
    setError('');
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const price = parseFloat(form.price);
    if (isNaN(price) || price <= 0) { setError('Ingresa un precio válido'); return; }
    if (!form.name.trim()) { setError('El nombre es obligatorio'); return; }

    if (editingId) {
      setSaving(true);
      const fallo = await updateProduct(editingId, {
        name: form.name.trim(),
        categoryId: form.categoryId,
        description: form.description.trim(),
        price,
        appliesTax: form.appliesTax,
      });
      setSaving(false);
      if (fallo) { setError(fallo); return; }
      closeModal();
      return;
    }

    const cat = menuCategories.find(c => c.id === form.categoryId)!;
    addProduct({
      categoryId: form.categoryId,
      categoryName: cat.name,
      categoryEmoji: cat.emoji,
      name: form.name.trim(),
      description: form.description.trim(),
      price,
      available: true,
      appliesTax: form.appliesTax,
    });
    closeModal();
    setForm(emptyForm);
  };

  const handleDelete = (id: string) => {
    if (deleteConfirm === id) { deleteProduct(id); setDeleteConfirm(null); }
    else { setDeleteConfirm(id); setTimeout(() => setDeleteConfirm(null), 3000); }
  };

  const handlePriceChange = (id: string, val: string) => {
    const n = parseFloat(val);
    if (!isNaN(n) && n >= 0) updateProductPrice(id, n);
  };

  const inputStyle = { backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)', color: 'var(--color-text)' };
  const onFocus = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => (e.target.style.borderColor = 'var(--color-accent)');
  const onBlur  = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => (e.target.style.borderColor = 'var(--color-border)');

  return (
    <div className="space-y-5 max-w-3xl mx-auto overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" style={{ color: 'var(--color-text)' }}>
            <Package className="w-6 h-6" style={{ color: '#E9C040' }} />
            Gestión de Productos
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
            {products.length} productos · <span style={{ color: 'var(--color-success)' }}>{products.filter(p => p.available).length} disponibles</span>
            {products.filter(p => !p.available).length > 0 && (
              <span style={{ color: 'var(--color-error)' }}> · {products.filter(p => !p.available).length} no disponibles</span>
            )}
          </p>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:opacity-90 self-start sm:self-auto"
          style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}
        >
          <Plus className="w-4 h-4" /> Nuevo Producto
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5" style={{ color: 'var(--color-text-muted)' }} />
        <input type="text" value={search} onChange={e => { setSearch(e.target.value); setActiveCategory('all'); }}
          placeholder="Buscar producto..."
          className="w-full pl-12 pr-4 py-3 rounded-xl outline-none transition-all"
          style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          onFocus={e => (e.target.style.borderColor = 'var(--color-accent)')}
          onBlur={e => (e.target.style.borderColor = 'var(--color-border)')} />
      </div>

      {/* Category Tabs */}
      <div className="flex gap-2 overflow-x-auto sm:flex-wrap sm:overflow-visible pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button onClick={() => { setActiveCategory('all'); setSearch(''); }}
          className="px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all shrink-0"
          style={activeCategory === 'all'
            ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
            : { backgroundColor: 'var(--color-card)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>
          Todos ({products.length})
        </button>
        {menuCategories.map(cat => {
          const count = products.filter(p => p.categoryId === cat.id).length;
          return (
            <button key={cat.id} onClick={() => { setActiveCategory(cat.id); setSearch(''); }}
              className="px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-all shrink-0"
              style={activeCategory === cat.id
                ? { backgroundColor: 'var(--color-accent)', color: '#ffffff' }
                : { backgroundColor: 'var(--color-card)', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>
              {cat.emoji} {cat.name} ({count})
            </button>
          );
        })}
      </div>

      {/* Products Table */}
      <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
        <div className="overflow-auto max-h-[calc(100vh-420px)] min-h-[260px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <table className="w-full min-w-[600px]">
            <thead>
              <tr className="sticky top-0 z-10" style={{ borderBottom: '1px solid var(--color-border)', backgroundColor: 'var(--color-card)' }}>
                {['Producto', 'Categoría', 'Descripción', 'Precio', 'Estado', ''].map((h, i) => (
                  <th key={i} className="px-3 py-3 text-left text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => (
                <tr key={p.id} className="transition-colors" style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <td className="px-3 py-2">
                    <p className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>{p.name}</p>
                     {p.includesTax !== false && (
                    <span
                      className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium"
                      style={p.appliesTax !== false
                        ? { backgroundColor: 'color-mix(in srgb, var(--color-success) 15%, transparent)', color: 'var(--color-success)' }
                        : { backgroundColor: 'color-mix(in srgb, var(--color-warning) 15%, transparent)', color: 'var(--color-warning)' }}
                      title={p.appliesTax !== false ? 'Al precio se le suma el IVA' : 'Este producto no paga IVA'}
                    >
                      {p.appliesTax !== false ? '+ IVA' : 'Sin IVA'}
                    </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-xs" style={{ color: '#E9C040' }}>{p.categoryEmoji} {p.categoryName}</span>
                  </td>
                  <td className="px-3 py-2">
                    <p className="text-xs max-w-[160px] truncate" style={{ color: 'var(--color-text-muted)' }}>{p.description}</p>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center rounded-lg overflow-hidden w-24" style={{ backgroundColor: 'var(--color-card-inner)', border: '1px solid var(--color-border)' }}>
                      <span className="text-xs pl-2" style={{ color: 'var(--color-text-muted)' }}>$</span>
                      <input
                        key={`${p.id}-${p.price}`}
                        type="number"
                        defaultValue={p.price}
                        min="0"
                        step="0.01"
                        onBlur={e => handlePriceChange(p.id, e.target.value)}
                        className="w-full px-1.5 py-1.5 text-sm bg-transparent outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        style={{ color: 'var(--color-text)' }}
                        onFocus={e => (e.target.parentElement!.style.borderColor = 'var(--color-accent)')}
                        onBlurCapture={e => (e.target.parentElement!.style.borderColor = 'var(--color-border)')}
                      />
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <button onClick={() => toggleProductAvailability(p.id)} className="flex items-center gap-2 transition-all hover:opacity-80">
                      {p.available
                        ? <ToggleRight className="w-6 h-6" style={{ color: 'var(--color-success)' }} />
                        : <ToggleLeft className="w-6 h-6" style={{ color: 'var(--color-text-muted)' }} />
                      }
                      <span className="text-xs" style={{ color: p.available ? 'var(--color-success)' : 'var(--color-text-muted)' }}>
                        {p.available ? 'Activo' : 'Inactivo'}
                      </span>
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEdit(p)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-all hover:opacity-70"
                        title="Editar producto">
                        <Pencil className="w-3.5 h-3.5" style={{ color: 'var(--color-info)' }} />
                      </button>
                      <button onClick={() => handleDelete(p.id)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-all"
                        title={deleteConfirm === p.id ? 'Confirmar eliminación' : 'Eliminar producto'}
                        style={deleteConfirm === p.id
                          ? { backgroundColor: 'var(--color-error)', transform: 'scale(1.05)' }
                          : { backgroundColor: 'transparent' }}>
                        <Trash2 className="w-3.5 h-3.5" style={{ color: deleteConfirm === p.id ? '#ffffff' : 'var(--color-error)' }} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="text-center py-12">
              <p style={{ color: 'var(--color-text-muted)' }}>No se encontraron productos</p>
            </div>
          )}
        </div>
      </div>

      {/* Modal: nuevo producto / editar producto */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={closeModal} />
          <div className="relative z-10 rounded-2xl p-6 w-full max-w-md shadow-2xl" style={{ backgroundColor: 'var(--color-card)', border: '1px solid var(--color-border)' }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-lg" style={{ color: 'var(--color-text)' }}>
                {editingId ? 'Editar Producto' : 'Nuevo Producto'}
              </h3>
              <button onClick={closeModal} className="transition-colors hover:opacity-70" style={{ color: 'var(--color-text-muted)' }}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Categoría</label>
                <select value={form.categoryId} onChange={update('categoryId')}
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none appearance-none cursor-pointer"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur}>
                  {menuCategories.map(c => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Nombre del producto</label>
                <input type="text" value={form.name} onChange={update('name')} placeholder="Ej: Bolón Especial"
                  required className="w-full px-4 py-2.5 rounded-xl text-sm outline-none transition-all"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
              </div>
              <div>
                <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Descripción</label>
                <textarea value={form.description} onChange={update('description')} placeholder="Describe el producto..."
                  rows={2} className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none transition-all"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
              </div>
              <div>
                <label className="block text-sm mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Precio ($)</label>
                <input type="number" value={form.price} onChange={update('price')} placeholder="0.00"
                  min="0" step="0.01" required
                  className="w-full px-4 py-2.5 rounded-xl text-sm outline-none transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
              </div>
               <label className="flex items-center gap-2.5 text-sm cursor-pointer" style={{ color: 'var(--color-text)' }}>
                <input type="checkbox" checked={form.appliesTax}
                  onChange={e => setForm(f => ({ ...f, appliesTax: e.target.checked }))} />
                <span>IVA</span>
              </label>
              {error && (
                <div className="flex items-center gap-2 text-sm px-3 py-2.5 rounded-xl" style={{ backgroundColor: 'color-mix(in srgb, var(--color-error) 15%, transparent)', color: 'var(--color-error)' }}>
                  <AlertCircle className="w-4 h-4 shrink-0" />{error}
                </div>
              )}
              <div className="flex gap-3 pt-1">
                <button type="button" onClick={closeModal}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm" style={{ backgroundColor: 'var(--color-card-inner)', color: 'var(--color-text-muted)' }}>
                  Cancelar
                </button>
                <button type="submit" disabled={saving}
                  className="flex-1 py-2.5 rounded-xl font-semibold text-sm hover:opacity-90 transition-all disabled:opacity-50"
                  style={{ backgroundColor: 'var(--color-accent)', color: '#ffffff' }}>
                  {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Agregar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}