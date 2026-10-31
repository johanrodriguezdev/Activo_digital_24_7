-- Reversión de 20261025120000_sales_page_flow (solo referencia: Prisma no ejecuta este archivo).
-- Solo elimina la tabla y el tipo nuevos; no afecta a ninguna otra tabla. Ejecutarla BORRA el
-- historial de flujos de agentes (las ofertas y páginas creadas por ellos se conservan).
DROP TABLE IF EXISTS "SalesPageFlow";
DROP TYPE IF EXISTS "SalesPageFlowStatus";
