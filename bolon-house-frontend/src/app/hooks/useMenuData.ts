import { useMemo } from 'react';
import { menuCategories as staticCategories, MenuCategory, MenuItem } from '../data/menu';
import { useAdmin } from '../context/AdminContext';

// Normaliza un texto para comparar sin importar mayúsculas/tildes/espacios extra
const normalizar = (texto: string) =>
  texto.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function useMenuData(): MenuCategory[] {
  const { products } = useAdmin();

  return useMemo(() => {
    // Guarda los productos originales de data/menu.ts por ID (b1, t1...) y por nombre
    const staticItemsById = new Map<string, MenuItem>();
    const staticItemsByName = new Map<string, MenuItem>();
    staticCategories.forEach(cat =>
      cat.items.forEach(item => {
        staticItemsById.set(item.id, item);
        staticItemsByName.set(normalizar(item.name), item);
      })
    );

    // Agrupa los productos de la base de datos por categoría
    const byCategory = new Map<string, MenuItem[]>();
    products
      .filter(p => p.available) // solo productos activos
      .forEach(p => {
        // Primero se busca por código del producto (sigue funcionando si se cambia el nombre);
        // si no tiene código (productos nuevos), se busca por nombre.
        const original =
          (p.codigoMenu ? staticItemsById.get(p.codigoMenu) : undefined) ??
          staticItemsByName.get(normalizar(p.name));
        const item: MenuItem = {
          id: p.id,
          name: p.name,
          description: p.description,
          price: p.price,
          variants: original?.variants, // conserva variantes si el nombre coincide
        };
        const lista = byCategory.get(p.categoryId) ?? [];
        lista.push(item);
        byCategory.set(p.categoryId, lista);
      });

    // Reconstruye las categorías usando emoji/subtitle originales, pero con items reales
    const resultado: MenuCategory[] = staticCategories.map(cat => ({
      ...cat,
      items: byCategory.get(cat.id) ?? [],
    }));

    // Si el admin creó una categoría nueva que no existía antes, la agrega también
    byCategory.forEach((items, catId) => {
      if (!resultado.find(c => c.id === catId)) {
        const productoEjemplo = products.find(p => p.categoryId === catId);
        resultado.push({
          id: catId,
          name: productoEjemplo?.categoryName ?? catId,
          emoji: productoEjemplo?.categoryEmoji ?? '🍽️',
          items,
        });
      }
    });

    return resultado.filter(cat => cat.items.length > 0);
  }, [products]);
}