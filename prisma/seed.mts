// Datos de demostración (`npm run db:seed`).
//
// No crea usuarios ni organizaciones y no toca nada si no se le indica una organización:
//   SEED_DEMO_ORG=<slug-de-tu-organización> npm run db:seed
// (el slug aparece en la URL pública de tus páginas de venta: /p/<slug>/...).
//
// Todo lo que crea queda marcado como DEMO (contactos, prospectos, pedidos y gastos) o con el
// prefijo «[DEMO]» (productos), y los paneles lo muestran separado de los datos reales.
// Es idempotente: si ya existe el producto de demostración, no hace nada.
// Se ejecuta a través de los servicios de la aplicación (validación y auditoría incluidas), en
// nombre del primer propietario de la organización, que es quien lanza el comando.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

const { db } = await import("@/server/db");
const { createProduct } = await import("@/server/modules/products/service");
const { createContact } = await import("@/server/modules/crm/contacts");
const { createLead } = await import("@/server/modules/crm/leads");
const { createOrder } = await import("@/server/modules/finance/orders");
const { createExpense } = await import("@/server/modules/finance/expenses");

const DEMO_PRODUCT = "[DEMO] Café de especialidad 500 g";

function daysAgo(days: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const slug = process.env.SEED_DEMO_ORG?.trim();
  if (!slug) {
    console.log("Sin SEED_DEMO_ORG: no se cargan datos de demostración.");
    console.log("Para cargarlos en tu organización: SEED_DEMO_ORG=<slug> npm run db:seed");
    return;
  }
  const org = await db.organization.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!org) throw new Error(`No existe ninguna organización con el slug indicado.`);
  const owner = await db.membership.findFirst({ where: { organizationId: org.id, role: "OWNER" }, orderBy: { createdAt: "asc" } });
  if (!owner) throw new Error("La organización no tiene propietario.");
  if (await db.product.findFirst({ where: { organizationId: org.id, name: DEMO_PRODUCT }, select: { id: true } })) {
    console.log(`«${org.name}» ya tiene los datos de demostración. No se cambia nada.`);
    return;
  }

  const ctx = { organizationId: org.id, userId: owner.userId, role: owner.role, actorType: "USER" as const, correlationId: `seed-${randomUUID()}` };

  const coffee = await createProduct(ctx, {
    name: DEMO_PRODUCT, type: "PHYSICAL", currency: "COP", price: "48000", unitCost: "21000",
    description: "Producto ficticio para explorar la aplicación.",
  });
  const course = await createProduct(ctx, {
    name: "[DEMO] Curso online de métodos de filtrado", type: "DIGITAL", currency: "COP", price: "120000", unitCost: "0",
    description: "Producto ficticio para explorar la aplicación.",
  });

  const people = [
    { firstName: "Ana", lastName: "Demo", email: "ana.demo@example.com" },
    { firstName: "Luis", lastName: "Demo", email: "luis.demo@example.com" },
    { firstName: "Marta", lastName: "Demo", email: "marta.demo@example.com" },
  ];
  const contacts = [];
  for (const p of people) contacts.push(await createContact(ctx, { ...p, source: "OTHER", sourceDetail: "Datos de demostración", dataOrigin: "DEMO" }));

  await createLead(ctx, { title: "[DEMO] Pedido mensual para oficina", contactId: contacts[0].id, productId: coffee.id, estimatedValue: "240000", dataOrigin: "DEMO" });
  await createLead(ctx, { title: "[DEMO] Interesado en el curso", contactId: contacts[1].id, productId: course.id, estimatedValue: "120000", dataOrigin: "DEMO" });

  await createOrder(ctx, { contactId: contacts[0].id, orderedAt: daysAgo(12), shippingCost: "9000", dataOrigin: "DEMO", items: [{ productId: coffee.id, quantity: "2" }] });
  await createOrder(ctx, { contactId: contacts[2].id, orderedAt: daysAgo(5), dataOrigin: "DEMO", items: [{ productId: course.id, quantity: "1" }] });

  await createExpense(ctx, { category: "SOFTWARE", description: "[DEMO] Suscripción de herramientas", amount: "60000", incurredAt: daysAgo(10), dataOrigin: "DEMO" });
  await createExpense(ctx, { category: "ADVERTISING", description: "[DEMO] Presupuesto de anuncios previsto", amount: "150000", incurredAt: daysAgo(3), isEstimate: "true", dataOrigin: "DEMO" });

  console.log(`Datos de demostración cargados en «${org.name}»: 2 productos, 3 contactos, 2 prospectos, 2 pedidos y 2 gastos (todos marcados como DEMO).`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Error al cargar los datos de demostración.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
