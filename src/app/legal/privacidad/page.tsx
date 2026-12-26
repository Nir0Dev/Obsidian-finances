import Link from "next/link";
import type { Metadata } from "next";
import { Surface } from "@/components/surface";
import {
  AAIP_CLAIMS_URL,
  AAIP_OFFICIAL_LEGEND,
  buildPrivacyMailto,
  getLegalConfig,
  getLegalDocument,
} from "@/features/legal/config";
import {
  LegalControllerCard,
  LegalDocumentLayout,
  type LegalTocItem,
} from "@/features/legal/legal-document-layout";

const doc = getLegalDocument("privacidad");

export const metadata: Metadata = {
  title: doc.title,
  description: doc.summary,
};

const toc: readonly LegalTocItem[] = [
  { id: "responsable", label: "Responsable del tratamiento" },
  { id: "datos", label: "Qué datos personales recolectamos" },
  { id: "obligatoriedad", label: "Obligatoriedad y consecuencias" },
  { id: "finalidad", label: "Finalidad y fundamento jurídico" },
  { id: "proveedores", label: "Proveedores y transferencias internacionales" },
  { id: "conservacion", label: "Plazos de conservación y borrado real" },
  { id: "seguridad", label: "Medidas de seguridad" },
  { id: "derechos", label: "Tus derechos y cómo ejercerlos" },
  { id: "aaip", label: "Órgano de control (AAIP)" },
  { id: "cambios", label: "Cambios en esta política" },
];

export default function LegalPrivacyPage() {
  const config = getLegalConfig();
  const rightsMailto = buildPrivacyMailto(
    config,
    "Ejercicio de derechos Ley 25.326 — Obsidian Finances",
  );

  return (
    <LegalDocumentLayout
      document={doc}
      lead="Esta Política de privacidad explica con transparencia qué datos personales tratamos en Obsidian Finances, para qué los usamos, con qué proveedores tecnológicos operamos, cuánto tiempo los conservamos y cómo ejercer tus derechos conforme a la Ley N° 25.326 y el Decreto N° 1558/2001."
      toc={toc}
    >
      <section id="responsable">
        <h2>1. Responsable del tratamiento</h2>
        <p>
          El tratamiento de datos personales en Obsidian Finances se realiza bajo la
          responsabilidad de la persona humana titular identificada a continuación:
        </p>
        <div className="mt-4">
          <LegalControllerCard />
        </div>
      </section>

      <section id="datos">
        <h2>2. Qué datos personales recolectamos</h2>
        <p>
          Recolectamos únicamente los datos necesarios para brindar el acceso seguro y las funciones
          que elegís usar dentro de Obsidian Finances. No pedimos DNI ni fecha de nacimiento.
        </p>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Categoría</th>
                <th>Ejemplos concretos en la aplicación</th>
                <th>Origen</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>Identidad, correo e IDs</strong>
                </td>
                <td>
                  Identificador único de usuario (Clerk ID), dirección de correo electrónico, nombre
                  o usuario, imagen de perfil y metadatos de sesión.
                </td>
                <td>Provistos por vos al registrarte o gestionados vía Clerk.</td>
              </tr>
              <tr>
                <td>
                  <strong>Perfil y preferencias</strong>
                </td>
                <td>
                  Moneda predeterminada (ARS o USD), cotización del dólar elegida, zona horaria y
                  preferencia de tema visual (guardada localmente en tu navegador).
                </td>
                <td>Configuración en Ajustes y navegador.</td>
              </tr>
              <tr>
                <td>
                  <strong>Cuentas y saldos</strong>
                </td>
                <td>
                  Nombres de cuentas, tipos/métodos personalizados, moneda, saldos iniciales y
                  saldos calculados.
                </td>
                <td>Cargados o importados por vos.</td>
              </tr>
              <tr>
                <td>
                  <strong>Ingresos, gastos y transferencias</strong>
                </td>
                <td>
                  Importes, moneda, fecha y hora, cuenta de origen y destino, categoría, notas
                  libres y registros de lotes de importación.
                </td>
                <td>Cargados o importados por vos.</td>
              </tr>
              <tr>
                <td>
                  <strong>Tarjetas de crédito</strong>
                </td>
                <td>
                  Banco, red, últimos 4 dígitos opcionales, límite, días de cierre y vencimiento,
                  resúmenes, pagos, ajustes y eventos del libro de tarjeta. Nunca solicitamos número
                  completo de tarjeta, vencimiento real ni CVV.
                </td>
                <td>Cargados o importados por vos.</td>
              </tr>
              <tr>
                <td>
                  <strong>Gastos fijos, vencimientos y objetivos</strong>
                </td>
                <td>
                  Servicios o pagos periódicos, importes previstos, frecuencias, fechas de
                  vencimiento, alertas en bandeja de entrada, metas de ahorro y reservas vinculadas
                  a cuentas.
                </td>
                <td>Cargados por vos y generados según tu calendario.</td>
              </tr>
              <tr>
                <td>
                  <strong>Notificaciones Web Push (opcional)</strong>
                </td>
                <td>
                  Endpoint técnico de entrega del navegador, claves criptográficas públicas de
                  suscripción (p256dh/auth), identificador de sesión vinculada y estado de entrega
                  de recordatorios genéricos.
                </td>
                <td>Solo si activás notificaciones desde Alertas.</td>
              </tr>
              <tr>
                <td>
                  <strong>Conversaciones y registros de IA (piloto cerrado opcional)</strong>
                </td>
                <td>
                  Mensajes del chat (vigencia de 24 h), vectores semánticos (solo notas/categorías y
                  nombres de metas/gastos fijos), recuerdos confirmados, consumo mensual en tokens y
                  costo USD.
                </td>
                <td>
                  Solo para cuentas habilitadas en el piloto que otorguen consentimiento específico.
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Constancias legales y datos técnicos</strong>
                </td>
                <td>
                  Registro en servidor de usuario autenticado, finalidad aceptada, versión legal,
                  fecha/hora de aceptación y eventual revocación; registros técnicos mínimos de error
                  o seguridad sin exponer secretos.
                </td>
                <td>Generados automáticamente por el servidor.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="obligatoriedad">
        <h2>3. Carácter obligatorio u optativo y consecuencias (art. 6 Ley 25.326)</h2>
        <ul>
          <li>
            <strong>Datos obligatorios para usar la cuenta:</strong> correo electrónico e
            identificación de acceso en Clerk, declaración de mayoría de edad (18+) y aceptación de
            los Términos y esta Política. Sin ellos no es posible crear o utilizar el espacio
            privado.
          </li>
          <li>
            <strong>Datos financieros cargados manualmente:</strong> su carga es voluntaria y
            necesaria únicamente para mostrar los saldos, gráficos, vencimientos y objetivos que vos
            decidas llevar. Si dejás campos opcionales vacíos (como notas o últimos 4 dígitos), la
            app sigue funcionando normalmente.
          </li>
          <li>
            <strong>Funciones estrictamente opcionales:</strong> las notificaciones Web Push y el
            asistente con IA (restringido a un piloto cerrado) requieren tu habilitación separada.
            No aceptarlas o revocarlas nunca impide el uso normal de Obsidian Finances.
          </li>
        </ul>
      </section>

      <section id="finalidad">
        <h2>4. Finalidad y fundamento jurídico del tratamiento</h2>
        <p>Tratamos tus datos únicamente para las siguientes finalidades determinadas:</p>
        <ul>
          <li>
            Autenticar tu cuenta, proteger tu sesión y aislar tus registros respecto de otros
            usuarios.
          </li>
          <li>
            Guardar, calcular, importar y exportar tus cuentas, movimientos, tarjetas, gastos fijos,
            alertas y objetivos personales.
          </li>
          <li>
            Enviar recordatorios genéricos de vencimientos en tu dispositivo cuando vos activás
            notificaciones Web Push.
          </li>
          <li>
            Interpretar consultas y registrar movimientos en lenguaje natural únicamente cuando
            participás en el piloto del asistente y otorgás tu consentimiento específico.
          </li>
          <li>
            Acreditar las aceptaciones legales vigentes, responder solicitudes de derechos de la Ley
            25.326 y mantener la seguridad e integridad operativa del servicio.
          </li>
        </ul>
        <p>
          <strong>Fundamento jurídico:</strong> tu consentimiento libre, expreso e informado (art. 5
          de la Ley N° 25.326), la relación derivada de tu solicitud de uso de la aplicación y el
          cumplimiento de obligaciones legales aplicables. No vendemos tus datos ni los utilizamos
          para publicidad dirigida ni perfilado comercial.
        </p>
      </section>

      <section id="proveedores">
        <h2>5. Destinatarios, proveedores y transferencias internacionales</h2>
        <p>
          Para operar la aplicación utilizamos proveedores tecnológicos que actúan como encargados
          de tratamiento o proveedores de infraestructura necesarios para el servicio:
        </p>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Proveedor</th>
                <th>Función verificada en el código</th>
                <th>Datos que trata</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>Clerk</strong>
                </td>
                <td>Autenticación, registro, sesiones, seguridad de cuenta y webhooks de alta/baja.</td>
                <td>Correo, nombre/usuario, credenciales, sesiones y Clerk user ID.</td>
              </tr>
              <tr>
                <td>
                  <strong>Supabase</strong>
                </td>
                <td>Base de datos PostgreSQL con políticas RLS por usuario autenticado.</td>
                <td>
                  Todos los datos financieros, preferencias, alertas, suscripciones push, registros
                  del asistente y constancias legales.
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Vercel</strong>
                </td>
                <td>Alojamiento web, ejecución de rutas de servidor y tarea programada diaria.</td>
                <td>Tráfico HTTP/TLS en tránsito y metadatos técnicos de solicitudes.</td>
              </tr>
              <tr>
                <td>
                  <strong>DolarAPI</strong>
                </td>
                <td>Consulta desde servidor de cotizaciones públicas de USD en Argentina.</td>
                <td>
                  <strong>Ningún dato personal tuyo:</strong> el servidor solo consulta cotizaciones
                  públicas generales.
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Servicios Web Push del navegador</strong> (Google FCM, Mozilla, Apple,
                  Microsoft)
                </td>
                <td>Entrega cifrada de avisos de vencimientos (solo si activás push).</td>
                <td>
                  Endpoint de suscripción y mensaje genérico cifrado («Tenés un vencimiento
                  próximo»), sin importes ni nombres de cuentas.
                </td>
              </tr>
              <tr>
                <td>
                  <strong>OpenRouter y proveedores de modelos</strong> (Parasail, Together,
                  Fireworks, CoreWeave, DeepInfra, Groq)
                </td>
                <td>Procesamiento de chat y vectores del asistente (solo piloto cerrado optativo).</td>
                <td>
                  Según lo detallado en la{" "}
                  <Link href="/legal/inteligencia-artificial">
                    página de Transparencia e Inteligencia Artificial
                  </Link>
                  .
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3>Transferencias internacionales (art. 12 Ley 25.326)</h3>
        <p>
          Los proveedores de infraestructura en la nube mencionados operan servidores y servicios
          fuera de la República Argentina, incluyendo jurisdicciones como{" "}
          <strong>Estados Unidos</strong>, que no integra actualmente el listado general de países
          con nivel adecuado de protección dictado por la AAIP.
        </p>
        <p>
          No afirmamos ubicaciones físicas o certificaciones que no hayan sido verificadas para este
          despliegue: la región concreta del proyecto en Supabase/Vercel y las salvaguardas
          contractuales de cada proveedor (acuerdos de procesamiento de datos / cláusulas
          contractuales modelo reconocidas por la AAIP) forman parte de las verificaciones
          obligatorias documentadas para la salida a producción. Al aceptar esta Política y utilizar
          el servicio, prestás tu consentimiento informado respecto de estas transferencias
          estrictamente necesarias para alojar y operar la aplicación.
        </p>
      </section>

      <section id="conservacion">
        <h2>6. Plazos de conservación y borrado real</h2>
        <ul>
          <li>
            <strong>Cuenta y datos financieros:</strong> se conservan mientras mantengas activa tu
            cuenta, salvo que elimines registros individuales, uses «Borrar mis movimientos» o
            «Empezar de cero» en Ajustes.
          </li>
          <li>
            <strong>Suscripciones Web Push:</strong> se eliminan al desactivar las notificaciones en
            tu dispositivo, al cerrar sesión en ese navegador, cuando vencen (máximo 90 días sin
            renovación) o cuando eliminás tu cuenta.
          </li>
          <li>
            <strong>Registros del asistente con IA (solo piloto):</strong> los mensajes vencen a las
            24 horas y dejan de ser visibles de inmediato; su purga física depende de la limpieza
            periódica configurada y de la reapertura del chat, o se ejecuta en el acto al revocar el
            consentimiento o eliminar la cuenta. Consultá el contraste técnico completo en{" "}
            <Link href="/legal/inteligencia-artificial#retencion">
              Transparencia e Inteligencia Artificial
            </Link>
            .
          </li>
          <li>
            <strong>Eliminación integral de la cuenta:</strong> desde{" "}
            <strong>Ajustes › Borrar datos y cuenta › Eliminar mi cuenta</strong> (y también cuando
            eliminás tu usuario desde Clerk mediante webhook <code>user.deleted</code>), la app
            ejecuta el borrado de tus registros en todas las tablas de usuario de Obsidian Finances
            (datos financieros, perfil, alertas, suscripciones push, registros del asistente y
            constancias de aceptación) y solicita la baja del usuario en Clerk.
          </li>
          <li>
            <strong>Alcance honesto sobre respaldos y fallos parciales:</strong> si al eliminar tu
            cuenta ocurriera un fallo parcial entre la base de datos y Clerk, la interfaz te lo
            informará para reintentar o pedir asistencia por correo. Además, los proveedores de
            infraestructura (como Supabase, Clerk o Vercel) pueden conservar copias de respaldo o
            registros técnicos temporales según sus propias ventanas operativas y políticas, sobre
            las cuales no prometemos borrado instantáneo fuera de nuestra base activa.
          </li>
        </ul>
      </section>

      <section id="seguridad">
        <h2>7. Medidas de seguridad</h2>
        <p>Aplicamos medidas técnicas y organizativas acordes al alcance actual del servicio:</p>
        <ul>
          <li>Cifrado en tránsito (HTTPS/TLS) entre tu navegador y los servidores.</li>
          <li>
            Políticas de seguridad a nivel de fila (Row-Level Security) en PostgreSQL que restringen
            el acceso a los registros del usuario autenticado por Clerk.
          </li>
          <li>
            Verificación de sesión en el servidor para acciones sensibles, límite de 10 minutos de
            sesión reciente y confirmación escrita para eliminar la cuenta.
          </li>
          <li>
            Notificaciones Web Push con textos genéricos y cifrado extremo a extremo del protocolo
            Web Push, sin incluir importes ni saldos, y desvinculación automática al cambiar de
            cuenta en el mismo navegador.
          </li>
        </ul>
      </section>

      <section id="derechos">
        <h2>8. Tus derechos y procedimiento para ejercerlos</h2>
        <p>
          Conforme a la Ley N° 25.326 y su Decreto Reglamentario N° 1558/2001, como titular de tus
          datos personales tenés derecho a:
        </p>
        <ul>
          <li>
            <strong>Derecho de acceso (art. 14):</strong> solicitar y obtener información completa
            sobre todos tus datos personales tratados en Obsidian Finances, de forma gratuita a
            intervalos no inferiores a seis meses (salvo que acredites un interés legítimo).{" "}
            <strong>Plazo máximo de respuesta: 10 días corridos</strong> desde la solicitud
            fehaciente.
          </li>
          <li>
            <strong>Derecho de rectificación, actualización y supresión (art. 16):</strong> corregir
            datos inexactos o incompletos, actualizarlos o solicitar su eliminación.{" "}
            <strong>Plazo máximo de cumplimiento: 5 días hábiles</strong> desde la recepción del
            reclamo.
          </li>
          <li>
            <strong>Revocación de consentimientos opcionales:</strong> podés desactivar las
            notificaciones push en Alertas y revocar el consentimiento del asistente con IA desde su
            pantalla en cualquier momento.
          </li>
        </ul>

        <Surface className="mt-4 p-4 sm:p-5">
          <p className="text-sm font-semibold text-[var(--ink)]">
            Importante: la exportación rápida en Excel/CSV NO equivale al acceso integral
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
            La herramienta de exportación disponible en{" "}
            <Link href="/dashboard/settings#data-export-title">Ajustes › Exportar</Link> descarga tus
            cuentas, configuración de tarjetas, categorías y movimientos en Excel o CSV para tu uso
            diario. Sin embargo, <strong>no incluye</strong> otros datos tratados por la app (como
            tu perfil de preferencias, gastos fijos, objetivos de ahorro, resúmenes/pagos de
            tarjeta, bandeja de alertas, suscripciones push, registros vigentes del asistente,
            constancias legales ni datos de perfil de Clerk). Para obtener el{" "}
            <strong>acceso integral</strong> del art. 14 de la Ley 25.326, escribinos por el canal
            de privacidad.
          </p>
        </Surface>

        <h3>Cómo enviar una solicitud (disponible aun sin sesión activa)</h3>
        <ol>
          <li>
            Enviá un correo a{" "}
            {rightsMailto ? (
              <a href={rightsMailto}>{config.privacyEmail.display}</a>
            ) : (
              <strong>{config.privacyEmail.display}</strong>
            )}{" "}
            indicando qué derecho deseás ejercer y la dirección de correo asociada a tu cuenta.
          </li>
          <li>
            <strong>Verificación proporcionada de identidad:</strong> para evitar entregas o
            borrados por terceros no autorizados, verificaremos que el pedido provenga del correo
            registrado o mediante una confirmación razonable de titularidad, sin pedirte copias de
            DNI ni documentación excesiva.
          </li>
          <li>
            <strong>Excepciones legales:</strong> conforme al art. 16 inc. 5 de la Ley 25.326, la
            supresión no procederá en la medida en que pudiera causar perjuicios a derechos o
            intereses legítimos de terceros, o cuando existiera una obligación legal de conservar
            determinados registros. En caso de corresponder una limitación o denegación fundada, te
            informaremos el motivo por escrito.
          </li>
        </ol>
      </section>

      <section id="aaip">
        <h2>9. Órgano de control y vía de reclamo</h2>
        <Surface className="border-[var(--accent-line)]/50 p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--subtle)]">
            Leyenda oficial — Art. 3 Resolución AAIP N° 14/2018
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink)]">{AAIP_OFFICIAL_LEGEND}</p>
          <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
            Si vencieran los plazos legales sin respuesta o considerás que tu solicitud no fue
            atendida adecuadamente, podés presentar una denuncia ante la AAIP en{" "}
            <a href={AAIP_CLAIMS_URL} target="_blank" rel="noopener noreferrer">
              argentina.gob.ar/aaip/datospersonales
            </a>{" "}
            o iniciar la acción judicial de protección de datos personales (Hábeas Data).
          </p>
        </Surface>
      </section>

      <section id="cambios">
        <h2>10. Cambios en esta Política</h2>
        <p>
          Si actualizamos esta Política de privacidad, publicaremos la nueva versión con su fecha de
          vigencia. Ante cambios sustanciales en las finalidades, proveedores o tratamiento de
          datos, notificaremos a las personas usuarias existentes y solicitaremos una nueva
          confirmación cuando corresponda.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
