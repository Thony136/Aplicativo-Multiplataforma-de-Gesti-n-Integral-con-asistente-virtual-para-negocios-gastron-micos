import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { MenuItem } from '../data/menu';
import { categoriaBackendAFrontend, categoriaFrontendABackend } from '../data/categorias';
import { api } from '../services/api';

export type ManagedProduct = MenuItem & {
  categoryId: string;
  categoryName: string;
  categoryEmoji: string;
  available: boolean;
  codigoMenu?: string;   // código del producto en la BD (b1, t1, ...); se usa para reconocer sus variantes
  includesTax?: boolean; // true = el precio ya incluye IVA
  appliesTax?: boolean;  // false = producto sin IVA
};

export type ProductChanges = {
  name: string;
  categoryId: string;
  description: string;
  price: number;
  appliesTax: boolean;
};

type AdminContextType = {
  products: ManagedProduct[];
  refreshProducts: () => Promise<void>;
  updateProductPrice: (id: string, price: number) => void;
  toggleProductAvailability: (id: string) => void;
  addProduct: (product: Omit<ManagedProduct, 'id'>) => void;
  updateProduct: (id: string, cambios: ProductChanges) => Promise<string | null>;
  deleteProduct: (id: string) => void;
};

const productoBackendAManagedProduct = (p: any): ManagedProduct => {
  const info = categoriaBackendAFrontend[p.categoria] || { id: 'especiales', name: p.categoria, emoji: '⭐' };
  return {
    id: p._id,
    name: p.nombre,
    description: p.descripcion || '',
    price: p.precio,
    categoryId: info.id,
    categoryName: info.name,
    categoryEmoji: info.emoji,
    available: p.disponible,
    codigoMenu: p.codigoMenu,
    includesTax: p.incluyeIva ?? true,
    appliesTax: p.aplicaIva ?? true,
  };
};

const AdminContext = createContext<AdminContextType | null>(null);

export function AdminProvider({ children }: { children: React.ReactNode }) {
  const [products, setProducts] = useState<ManagedProduct[]>([]);

  const refreshProducts = useCallback(async () => {
    try {
      const data = await api.listarProductos();
      setProducts(data.map(productoBackendAManagedProduct));
    } catch {
      // se reintenta cuando el componente que lo necesita vuelva a montar
    }
  }, []);

  useEffect(() => {
    refreshProducts();

    const intervalo = setInterval(() => {
      refreshProducts();
    }, 3000); // cada 3 segundos vuelve a pedir los productos

    return () => clearInterval(intervalo);
  }, [refreshProducts]);

  const updateProductPrice = (id: string, price: number) => {
    api
      .actualizarProducto(id, { precio: price })
      .then(() => setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, price } : p))))
      .catch(() => {});
  };

  const toggleProductAvailability = (id: string) => {
    const actual = products.find((p) => p.id === id);
    if (!actual) return;
    api
      .actualizarProducto(id, { disponible: !actual.available })
      .then(() => setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, available: !p.available } : p))))
      .catch(() => {});
  };

  const addProduct = (product: Omit<ManagedProduct, 'id'>) => {
    const categoria = categoriaFrontendABackend[product.categoryId] || product.categoryName;
    api
      .crearProducto({
        nombre: product.name,
        categoria,
        descripcion: product.description,
        precio: product.price,
        disponible: product.available,
        aplicaIva: product.appliesTax ?? true,
      })
      .then((creado) => setProducts((prev) => [...prev, productoBackendAManagedProduct(creado)]))
      .catch(() => {});
  };

  // Devuelve null si se guardó bien, o el mensaje de error si falló.
  const updateProduct = (id: string, cambios: ProductChanges): Promise<string | null> => {
    const categoria = categoriaFrontendABackend[cambios.categoryId] || cambios.categoryId;
    return api
      .actualizarProducto(id, {
        nombre: cambios.name,
        categoria,
        descripcion: cambios.description,
        precio: cambios.price,
        aplicaIva: cambios.appliesTax,
      })
      .then((actualizado) => {
        setProducts((prev) => prev.map((p) => (p.id === id ? productoBackendAManagedProduct(actualizado) : p)));
        return null;
      })
      .catch((e) => (e instanceof Error && e.message ? e.message : 'No se pudo guardar el producto'));
  };

  const deleteProduct = (id: string) => {
    api
      .eliminarProducto(id)
      .then(() => setProducts((prev) => prev.filter((p) => p.id !== id)))
      .catch(() => {});
  };

  return (
    <AdminContext.Provider
      value={{
        products, refreshProducts, updateProductPrice, toggleProductAvailability, addProduct, updateProduct, deleteProduct,
      }}
    >
      {children}
    </AdminContext.Provider>
  );
}

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error('useAdmin must be used within AdminProvider');
  return ctx;
}