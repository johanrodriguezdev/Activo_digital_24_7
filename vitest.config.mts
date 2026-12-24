import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const testDatabaseUrl = process.env.DATABASE_URL_TEST;
if (!testDatabaseUrl) {
  throw new Error("Falta DATABASE_URL_TEST en .env (ver docs/TESTING.md).");
}
if (testDatabaseUrl === process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL_TEST debe ser distinta de DATABASE_URL: las pruebas borran la base de datos.");
}

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Las pruebas de integración comparten la base de datos de pruebas (p. ej. la cola de tareas).
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
    env: {
      DATABASE_URL: testDatabaseUrl,
      BETTER_AUTH_SECRET: "test-secret-solo-para-pruebas-automaticas-0123456789",
      BETTER_AUTH_URL: "http://localhost:3000",
      AI_DEFAULT_PROVIDER: "mock",
      // Clave de cifrado SOLO para pruebas (no es la de ningún entorno real); las pruebas no dependen de .env.
      APP_ENCRYPTION_KEY: "746573742d6b65792d736f6c6f2d706172612d707275656261732d3031323334",
      NODE_ENV: "test",
    },
  },
});
