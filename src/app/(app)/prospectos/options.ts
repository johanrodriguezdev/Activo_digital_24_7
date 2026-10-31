import "server-only";
import { listContactOptions } from "@/server/modules/crm/contacts";
import { listOfferOptions } from "@/server/modules/offers/service";
import { listMembers } from "@/server/modules/organizations/service";
import { listProductOptions } from "@/server/modules/products/service";
import type { TenantContext } from "@/server/permissions";

/** Opciones de los selectores del formulario de prospecto. */
export async function leadFormOptions(ctx: TenantContext, { withContacts = false } = {}) {
  const [products, offers, members, contacts] = await Promise.all([
    listProductOptions(ctx),
    listOfferOptions(ctx),
    listMembers(ctx),
    withContacts ? listContactOptions(ctx) : Promise.resolve([]),
  ]);
  return {
    products: products.map((p) => ({ value: p.id, label: p.name })),
    offers: offers.map((o) => ({ value: o.id, label: `${o.name} · ${o.product.name}` })),
    members: members.map((m) => ({ value: m.user.id, label: m.user.name || m.user.email })),
    contacts: contacts.map((c) => ({ value: c.id, label: `${[c.firstName, c.lastName].filter(Boolean).join(" ")}${c.email ? ` · ${c.email}` : ""}` })),
  };
}
