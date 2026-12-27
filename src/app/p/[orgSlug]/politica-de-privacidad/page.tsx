import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getPublicPrivacyContact } from "@/server/modules/organizations/service";

// Política básica para los formularios de la organización. Solo describe lo que la aplicación hace de verdad
// con los datos; el responsable y su contacto los registra una persona en Administración o al publicar.

export const metadata: Metadata = { title: { absolute: "Política de tratamiento de datos" }, robots: { index: false, follow: true } };

export default async function PrivacyPage({ params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  await connection();
  const org = await getPublicPrivacyContact(orgSlug);
  if (!org) notFound();
  const contact = <a href={`mailto:${org.email}`} className="font-medium underline underline-offset-2">{org.email}</a>;
  const sections: { title: string; body: React.ReactNode }[] = [
    { title: "Quién es responsable de tus datos", body: <p>{org.name}{org.address ? `, ${org.address}` : ""}. Correo de contacto: {contact}.</p> },
    { title: "Qué datos pedimos", body: <p>Los que escribes en nuestros formularios: nombre, teléfono, correo electrónico si se solicita y, cuando haces un pedido, la dirección de entrega.</p> },
    {
      title: "Para qué los usamos",
      body: (
        <ul className="list-disc space-y-1 pl-5">
          <li>Gestionar tu pedido o tu solicitud: confirmarla, entregarla y atender cambios o reclamos.</li>
          <li>Contactarte sobre el producto o servicio por el que nos escribiste.</li>
          <li>Enviarte novedades solo si marcaste la casilla correspondiente.</li>
        </ul>
      ),
    },
    { title: "Con quién los compartimos", body: <p>Solo con quienes necesitamos para cumplir tu pedido, como el proveedor que lo despacha y la transportadora que lo entrega, y con las autoridades cuando la ley lo exija. No vendemos tus datos.</p> },
    { title: "Cuánto tiempo los guardamos", body: <p>El necesario para atender tu pedido o solicitud y cumplir las obligaciones legales asociadas.</p> },
    { title: "Tus derechos", body: <p>Puedes conocer, actualizar, corregir o suprimir tus datos, pedir prueba de tu autorización y revocarla. Escribe a {contact} indicando tu nombre y lo que solicitas. También puedes presentar una queja ante la autoridad de protección de datos de tu país; en Colombia, la Superintendencia de Industria y Comercio.</p> },
  ];
  return (
    <main className="min-h-screen bg-white px-5 py-14 text-zinc-700">
      <article className="mx-auto flex max-w-2xl flex-col gap-8 text-base leading-relaxed">
        <header>
          <p className="text-sm font-medium text-zinc-500">{org.name}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950">Política de tratamiento de datos personales</h1>
        </header>
        {sections.map((s) => (
          <section key={s.title} className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold text-zinc-950">{s.title}</h2>
            {s.body}
          </section>
        ))}
      </article>
    </main>
  );
}
