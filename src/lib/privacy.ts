/** Dirección reservada de la política básica alojada por la aplicación. */
export const PRIVACY_PAGE_SLUG = "politica-de-privacidad";

/**
 * Política que se enlaza en los formularios: la propia de la organización o, si no tiene, la página básica
 * alojada aquí, que solo existe cuando una persona registró el correo de contacto.
 */
export function effectivePrivacyUrl(org: { slug: string; privacyPolicyUrl: string | null; privacyContactEmail: string | null }): string | null {
  return org.privacyPolicyUrl ?? (org.privacyContactEmail ? `/p/${org.slug}/${PRIVACY_PAGE_SLUG}` : null);
}
