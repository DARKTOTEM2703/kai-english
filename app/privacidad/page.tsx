import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

export const metadata: Metadata = { title: "Aviso de privacidad · Kai" };

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 rounded-3xl bg-card p-5">
      <h2 className="text-lg font-black">{title}</h2>
      {children}
    </section>
  );
}

export default async function Privacy() {
  await connection(); // El contacto se lee al servir la página, no al compilar.
  const contact = process.env.PRIVACY_CONTACT?.trim();
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-5 px-5 py-6">
      <Link href="/" className="self-start rounded-full border-2 border-line bg-card px-4 py-2 text-sm font-bold">← Volver a Kai</Link>
      <h1 className="text-2xl font-black">Aviso de privacidad</h1>
      <p>Kai es un tutor de inglés por voz. Aquí te contamos qué datos usa y para qué.</p>
      <Block title="Qué guardamos">
        <ul className="list-disc pl-5">
          <li>De tu cuenta de Google: tu nombre, tu correo y un identificador. No vemos tu contraseña ni tus correos.</li>
          <li>Tus pláticas recientes en texto y los datos que le cuentas a Kai, para que te recuerde.</li>
          <li>Tu apodo, nivel, progreso, frases en repaso y sonidos por practicar.</li>
          <li>Cuánto usas la app, para respetar los límites de gasto.</li>
          <li>Si activas los avisos, la dirección de notificaciones de tu equipo y la hora que elegiste.</li>
        </ul>
        <p>Evita contarle a Kai datos delicados, como contraseñas, datos bancarios o de salud.</p>
      </Block>
      <Block title="Tu voz">
        <p>Tus grabaciones se envían a Google Cloud para entender lo que dices y calificar tu pronunciación. Kai no las guarda; solo conserva el texto de la plática. El micrófono se apaga al terminar o al salir de Kai.</p>
      </Block>
      <Block title="Para qué los usamos">
        <p>Para darte acceso, adaptar la práctica a ti, guardar tu progreso, mandarte los recordatorios que actives y controlar el gasto. No usamos tus datos para publicidad.</p>
      </Block>
      <Block title="Quién puede verlos">
        <p>Los datos se guardan y procesan en Google Cloud, con servidores que pueden estar fuera de México. Quien administra Kai ve en su panel tu nombre, correo, último uso y gasto, y puede acceder a la base de datos para darle mantenimiento.</p>
        <p>Si te agregaron a un equipo, sus integrantes ven tu nombre, puntos y racha.</p>
      </Block>
      <Block title="Cookies">
        <p>Usamos una cookie para mantener tu sesión abierta hasta 7 días. Puedes cerrarla antes en Perfil y ajustes. El botón de Google puede usar las suyas.</p>
      </Block>
      <Block title="Cómo borrar tus datos">
        <p>En Perfil y ajustes, “Borrar memoria” elimina tus pláticas, lo que Kai recuerda y tu progreso. Se conservan tu cuenta, apodo, nivel, meta, avisos y registro de uso.</p>
        <p>
          Para consultar, corregir o eliminar todos tus datos, u oponerte a su uso,{" "}
          {contact ? <>escribe a <a href={`mailto:${contact}`} className="font-bold break-all underline">{contact}</a>.</> : "contacta a quien te compartió Kai."}
        </p>
      </Block>
    </main>
  );
}
