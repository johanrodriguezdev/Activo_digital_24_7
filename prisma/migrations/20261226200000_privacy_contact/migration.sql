-- Datos de contacto para la política de privacidad básica alojada por la aplicación (aditiva).
ALTER TABLE "Organization" ADD COLUMN "privacyContactEmail" TEXT;
ALTER TABLE "Organization" ADD COLUMN "privacyContactAddress" TEXT;
