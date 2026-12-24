import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

// Redirección optimista: solo comprueba que exista la cookie de sesión.
// La validación real de la sesión, la organización y los permisos se hace en el servidor (requireTenant).
const PUBLIC_PREFIXES = ["/login", "/registro", "/api/auth", "/p/"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  // Identificador de correlación generado en el servidor (no se acepta uno arbitrario del cliente).
  requestHeaders.set("x-correlation-id", crypto.randomUUID());

  const isPublic = pathname === "/" || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!isPublic && !getSessionCookie(request)) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  // Recursos estáticos sin sesión: los del framework y los iconos de la app (pestaña del navegador).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
