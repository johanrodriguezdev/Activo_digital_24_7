import { dec } from "@/lib/money";
import { httpsImageUrls, type CatalogFilters, type CatalogItem, type CatalogProvider } from "./provider";

// Catálogo simulado (TEST): ítems fijos, sin aleatoriedad y con nombres genéricos sin marcas reales.
// Cubre los casos de la especificación: margen alto, margen negativo, stock 0, stock desconocido,
// afirmación de salud, producto de talla, producto frágil y un ítem sin precio sugerido.

interface MockRow {
  id: string;
  name: string;
  description: string;
  category: string;
  supplierName: string;
  cost: string | null;
  price: string | null;
  stock: number | null;
  images: string[];
  caso: string;
}

const ROWS: MockRow[] = [
  {
    id: "sim-001",
    name: "Organizador de cables magnético",
    description: "Organizador de escritorio con imanes que sujeta hasta 6 cables. Evita que los cables se caigan detrás del escritorio. Se instala con adhesivo.",
    category: "Hogar y oficina",
    supplierName: "Bodega simulada Bogotá",
    cost: "12000",
    price: "49900",
    stock: 250,
    // La URL http se descarta al normalizar (solo se guardan imágenes https).
    images: ["https://example.com/simulado/organizador-1.jpg", "http://example.com/simulado/organizador-inseguro.jpg"],
    caso: "margen alto",
  },
  {
    id: "sim-002",
    name: "Lámpara de escritorio plegable",
    description: "Lámpara LED plegable con tres intensidades de luz y puerto de carga.",
    category: "Hogar y oficina",
    supplierName: "Bodega simulada Medellín",
    cost: "60000",
    price: "55000",
    stock: 40,
    images: [],
    caso: "margen negativo",
  },
  {
    id: "sim-003",
    name: "Soporte de celular para auto",
    description: "Soporte con pinza para la rejilla de ventilación. Sostiene el celular mientras conduces y se ajusta con una mano.",
    category: "Accesorios para vehículos",
    supplierName: "Bodega simulada Bogotá",
    cost: "9000",
    price: "35000",
    stock: 0,
    images: [],
    caso: "stock 0",
  },
  {
    id: "sim-004",
    name: "Botella térmica de 1 litro",
    description: "Botella de acero inoxidable que mantiene el agua fría durante horas. Tapa a prueba de derrames.",
    category: "Deportes",
    supplierName: "Bodega simulada Cali",
    cost: "15000",
    price: "45000",
    stock: null,
    images: [],
    caso: "stock desconocido",
  },
  {
    id: "sim-005",
    name: "Faja lumbar que alivia el dolor de espalda",
    description: "Faja elástica que, según el proveedor, cura y alivia el dolor de espalda en pocos días.",
    category: "Salud y bienestar",
    supplierName: "Bodega simulada Bogotá",
    cost: "20000",
    price: "79900",
    stock: 120,
    images: [],
    caso: "afirmación de salud",
  },
  {
    id: "sim-006",
    name: "Camiseta deportiva de secado rápido",
    description: "Camiseta transpirable para entrenar. Disponible en talla S, M, L y XL.",
    category: "Ropa",
    supplierName: "Bodega simulada Medellín",
    cost: "14000",
    price: "39900",
    stock: 80,
    images: [],
    caso: "producto de talla",
  },
  {
    id: "sim-007",
    name: "Jarrón de cerámica decorativo",
    description: "Jarrón de cerámica esmaltada para flores secas o naturales. Pieza frágil: requiere embalaje reforzado.",
    category: "Decoración",
    supplierName: "Bodega simulada Cali",
    cost: "18000",
    price: "59900",
    stock: 30,
    images: [],
    caso: "producto frágil",
  },
  {
    id: "sim-008",
    name: "Cepillo eléctrico limpiador multiusos",
    description: "Cepillo giratorio con cuatro cabezales para limpiar juntas, baños y cocina sin esfuerzo.",
    category: "Hogar y oficina",
    supplierName: "Bodega simulada Bogotá",
    cost: "22000",
    price: null,
    stock: 60,
    images: [],
    caso: "sin precio sugerido",
  },
];

function toItem(row: MockRow): CatalogItem {
  return {
    externalId: row.id,
    name: row.name,
    description: row.description,
    imageUrls: httpsImageUrls(row.images),
    supplierCost: row.cost === null ? null : dec(row.cost),
    suggestedPrice: row.price === null ? null : dec(row.price),
    stock: row.stock,
    category: row.category,
    supplierName: row.supplierName,
    raw: { id: row.id, caso: row.caso, simulado: true },
  };
}

function matches(row: MockRow, f: CatalogFilters) {
  if (f.category && row.category.toLowerCase() !== f.category.trim().toLowerCase()) return false;
  if (f.q && !row.name.toLowerCase().includes(f.q.trim().toLowerCase())) return false;
  if (f.minPrice !== undefined || f.maxPrice !== undefined) {
    // Con filtro de precio, un ítem sin precio sugerido no se puede comparar: se excluye.
    if (row.price === null) return false;
    const price = dec(row.price);
    if (f.minPrice !== undefined && price.lessThan(f.minPrice)) return false;
    if (f.maxPrice !== undefined && price.greaterThan(f.maxPrice)) return false;
  }
  return true;
}

/** Ítems simulados (sin filtros), para pruebas y para la vista previa del catálogo simulado. */
export function mockCatalogItems(): CatalogItem[] {
  return ROWS.map(toItem);
}

export function createMockCatalogProvider(): CatalogProvider {
  return {
    source: "simulado",
    async listProducts(filters, signal) {
      if (signal.aborted) throw new Error("Sincronización cancelada.");
      return { items: ROWS.filter((row) => matches(row, filters)).slice(0, filters.maxItems).map(toItem), skippedInvalid: 0 };
    },
  };
}
