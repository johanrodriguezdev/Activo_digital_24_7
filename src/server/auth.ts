import "server-only";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { db } from "./db";
import { createPersonalOrganization } from "./modules/organizations/service";

export const PASSWORD_MIN_LENGTH = 10;

export const auth = betterAuth({
  appName: "AI Revenue OS",
  baseURL: process.env.BETTER_AUTH_URL,
  secret: process.env.BETTER_AUTH_SECRET,
  trustedOrigins: process.env.BETTER_AUTH_URL ? [process.env.BETTER_AUTH_URL] : [],
  database: prismaAdapter(db, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: 128,
    autoSignIn: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 días
    updateAge: 60 * 60 * 24, // renovar como máximo una vez al día
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
  },
  databaseHooks: {
    user: {
      create: {
        // Cada usuario nuevo obtiene su propia organización como OWNER.
        after: async (user) => {
          await createPersonalOrganization(user.id, user.name);
        },
      },
    },
  },
  // nextCookies debe ir al final: permite que las Server Actions establezcan la cookie de sesión.
  plugins: [nextCookies()],
});
