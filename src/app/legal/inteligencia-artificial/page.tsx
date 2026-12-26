import Link from "next/link";
import type { Metadata } from "next";
import { Surface } from "@/components/surface";
import { CURRENT_CONSENT_VERSION } from "@/features/assistant/consent";
import { getLegalDocument } from "@/features/legal/config";
import { LegalDocumentLayout, type LegalTocItem } from "@/features/legal/legal-document-layout";

const doc = getLegalDocument("inteligencia-artificial");

export const metadata: Metadata = {
  title: doc.title,
  description: doc.summary,
};

const toc: readonly LegalTocItem[] = [
  { id: "alcance", label: "Piloto cerrado y consentimiento independiente" },
  { id: "datos-enviados", label: "Qué datos recibe cada proveedor" },
  { id: "calculos-memoria", label: "Cálculos SQL, búsqueda semántica y recuerdos" },
  { id: "retencion", label: "Expiración de 24 h vs. purga y política ZDR" },
  { id: "revocacion", label: "Revocación y borrado de datos del asistente" },
  { id: "errores", label: "Errores, límites y corrección humana" },
];

export default function LegalAiPage() {
  return (
    <LegalDocumentLayout
      document={doc}
      lead="Información transparente y verificada contra el código sobre el asistente financiero con inteligencia artificial de Obsidian Finances, su carácter optativo en piloto cerrado, los datos enviados a terceros, la retención real y tus controles de revocación."
      toc={toc}
    >
      <section id="alcance">
        <h2>1. Piloto cerrado y consentimiento independiente</h2>
        <p>
          El asistente financiero con IA <strong>no está habilitado de forma general</strong> ni es
          necesario para usar Obsidian Finances. Su acceso se encuentra restringido mediante un
          interruptor de entorno (<code>ASSISTANT_ENABLED</code>) y una lista explícita de cuentas
          habilitadas para el piloto cerrado.
        </p>
        <p>
          Aun cuando tu cuenta forme parte del piloto, el asistente permanece desactivado hasta que
          otorgues un <strong>consentimiento específico e independiente</strong> (versión vigente
          del consentimiento del asistente: <code>{CURRENT_CONSENT_VERSION}</code>), separado de la
          aceptación general de los Términos y la Política de privacidad. Podés usar todas las demás
          secciones de Obsidian Finances sin activar ni aceptar funciones de IA.
        </p>
      </section>

      <section id="datos-enviados">
        <h2>2. Qué datos recibe cada proveedor externo</h2>
        <p>
          Cuando el asistente está habilitado y consentido, las consultas se enrutan a través de{" "}
          <strong>OpenRouter</strong> hacia modelos y proveedores específicos definidos en el
          código (<code>src/features/assistant/openrouter.ts</code>). El endpoint directo de
          DeepSeek se encuentra explícitamente excluido en la política de enrutamiento del código.
        </p>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Función</th>
                <th>Modelo y proveedores configurados vía OpenRouter</th>
                <th>Qué datos se envían en la solicitud</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>Chat e interpretación de consultas</strong>
                </td>
                <td>
                  Modelo principal: <code>deepseek/deepseek-v4.1-flash-1214</code> (Parasail,
                  Together, Fireworks).
                  <br />
                  Modelo de respaldo ante caída/límite: <code>openai/gpt-oss-120b</code> (CoreWeave,
                  DeepInfra, Groq).
                </td>
                <td>
                  El texto que escribís en el mensaje actual, la fecha actual en Argentina, los
                  nombres de tus cuentas (con moneda y tipo), los nombres de tus categorías de
                  ingreso y gasto, y hasta los últimos <strong>6 mensajes recientes</strong> de tu
                  conversación (que pueden incluir importes mencionados en el chat).
                  <br />
                  Si hacés una pregunta abierta que pide interpretar tus finanzas o combinar
                  consultas, una segunda llamada también puede recibir un resumen estructurado de
                  resultados calculados por SQL (importes, monedas, cantidades y filtros aplicados).
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Transcripción de voz por micrófono (opcional)</strong>
                </td>
                <td>
                  Modelo: <code>openai/whisper-large-v3-turbo</code> (DeepInfra).
                </td>
                <td>
                  Solo si presionás el micrófono para dictar un mensaje: audio de hasta{" "}
                  <strong>60 segundos / 600 KB</strong> (WebM, OGG o M4A) enviado únicamente para
                  transcribirlo a texto y que revises el importe antes de enviar. El archivo de
                  audio se descarta al finalizar la solicitud y no se almacena en la base de datos
                  ni en logs.
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Vectores de búsqueda por significado (embeddings)</strong>
                </td>
                <td>
                  Modelo: <code>baai/bge-m3</code> (Parasail, DeepInfra).
                </td>
                <td>
                  Exclusivamente la <strong>nota y el nombre de categoría</strong> de tus
                  movimientos, y los <strong>nombres</strong> de tus objetivos y gastos fijos, junto
                  con el texto de búsqueda cuando consultás por concepto.{" "}
                  <strong>Nunca</strong> se envían importes, nombres de cuentas ni fechas para
                  generar vectores.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          El código nunca envía tu correo electrónico, tu contraseña ni tu identificador de Clerk
          dentro de los mensajes al modelo. Evitá igualmente escribir datos sensibles innecesarios
          (como DNI, contraseñas o números completos de tarjeta) dentro del chat o en notas de
          movimientos.
        </p>
      </section>

      <section id="calculos-memoria">
        <h2>3. Cálculos SQL, búsqueda semántica y «Lo que recuerdo»</h2>
        <ul>
          <li>
            <strong>Cálculos exactos en PostgreSQL:</strong> los saldos, sumas, promedios, máximos y
            mínimos se calculan en tu base de datos mediante funciones SQL de solo lectura con
            aislamiento RLS por usuario; el modelo elige qué herramienta consultar, no hace las
            cuentas aritméticas.
          </li>
          <li>
            <strong>Búsqueda semántica:</strong> los vectores (1.024 dimensiones) y el texto
            indexado se guardan en <code>assistant_embeddings</code> aislados por usuario, con
            borrado en cascada cuando eliminás el movimiento, objetivo o gasto fijo original.
          </li>
          <li>
            <strong>Memoria de preferencias («Lo que recuerdo»):</strong> si confirmás guardar una
            regla de comercio→categoría, una cuenta habitual por moneda o una selección de concepto,
            se almacena en <code>assistant_memories</code> y se aplica en el código de la aplicación
            sin enviarse automáticamente al modelo. Podés ver y borrar cada recuerdo o todos juntos
            desde la misma pantalla del asistente.
          </li>
        </ul>
      </section>

      <section id="retencion">
        <h2>4. Expiración de 24 h vs. purga y política de retención cero (ZDR)</h2>
        <p>
          Queremos ser completamente precisos sobre la diferencia entre lo que el código configura y
          lo que depende de procesos programados o terceros:
        </p>
        <Surface className="mt-3 p-4 sm:p-5">
          <ul className="mt-0">
            <li>
              <strong>Historial de chat (expiración a las 24 h vs. purga física):</strong> cada
              mensaje se guarda con vencimiento a las 24 horas (<code>expires_at</code>). Apenas se
              cumplen 24 horas, la política RLS bloquea su lectura inmediatamente. Sin embargo, el{" "}
              <strong>borrado físico (purga)</strong> en la base se ejecuta mediante dos mecanismos:
              (a) una tarea horaria de <code>pg_cron</code> en PostgreSQL <em>cuando la extensión está habilitada</em> en el proyecto de Supabase, y (b) una limpieza automática al
              volver a abrir el asistente. Si deseás el borrado físico inmediato sin esperar la
              próxima purga, podés revocar el consentimiento del asistente.
            </li>
            <li>
              <strong>Otros registros técnicos del asistente:</strong> los identificadores de
              envío (<code>assistant_requests</code>, sin texto ni importes) se limpian junto con el
              historial de 24 h. El registro de operaciones para el botón Deshacer (
              <code>assistant_operations</code>) y el contador mensual de tokens/costo USD para el
              cupo del piloto (<code>assistant_usage</code>) se conservan mientras exista la cuenta
              para control operativo y de presupuesto, y se borran al eliminar la cuenta.
            </li>
            <li>
              <strong>Retención cero (ZDR) en OpenRouter y proveedores:</strong> cada solicitud que
              envía nuestro servidor incluye expresamente{" "}
              <code>provider: &#123; only: [...], zdr: true, data_collection: &quot;deny&quot;, require_parameters: true &#125;</code>.
              No obstante, el cumplimiento efectivo de no retención y no registro también depende de
              que el registro de prompts permanezca desactivado en la cuenta de OpenRouter y del
              cumplimiento contractual y técnico de OpenRouter y cada proveedor listado. Por eso
              informamos los controles activos en código sin prometer garantías absolutas sobre
              infraestructura de terceros fuera de nuestro control directo.
            </li>
          </ul>
        </Surface>
      </section>

      <section id="revocacion">
        <h2>5. Revocación y borrado de datos del asistente</h2>
        <p>
          Podés retirar tu consentimiento en cualquier momento desde{" "}
          <Link href="/dashboard/settings#asistente">Ajustes › Asistente › Privacidad</Link> con el
          botón <strong>«Retirar consentimiento»</strong>.
        </p>
        <p>Al revocar el consentimiento:</p>
        <ul>
          <li>
            Se eliminan de forma inmediata tus mensajes del chat (incluidos los vencidos), tus
            vectores semánticos (<code>assistant_embeddings</code>), tus recuerdos (
            <code>assistant_memories</code>) y tus solicitudes técnicas (
            <code>assistant_requests</code>).
          </li>
          <li>
            Se deja constancia de la fecha y hora de revocación del consentimiento de IA.
          </li>
          <li>
            <strong>No se modifican ni eliminan</strong> tus cuentas, saldos ni movimientos
            financieros ya registrados.
          </li>
        </ul>
      </section>

      <section id="errores">
        <h2>6. Errores, límites y corrección humana</h2>
        <ul>
          <li>
            <strong>Posibles errores de interpretación:</strong> los modelos de lenguaje pueden
            malinterpretar notas ambiguas, categorías o conceptos abiertos. Ninguna respuesta del
            asistente es asesoramiento financiero, contable, tributario ni de inversión.
          </li>
          <li>
            <strong>Control y corrección inmediata:</strong> cada movimiento creado por el asistente
            muestra un botón <strong>Deshacer</strong> (disponible durante 24 horas desde el chat), y
            en todo momento podés revisar, editar o eliminar cualquier movimiento manualmente desde{" "}
            <Link href="/dashboard/transactions">Movimientos</Link>.
          </li>
          <li>
            <strong>Alcance actual del piloto:</strong> admite mensajes escritos y dictado por voz
            transcripto a texto para tu revisión previa. No procesa fotos de tickets ni registra
            compras en cuotas o pagos de gastos fijos desde el chat.
          </li>
        </ul>
        <p>
          Para ejercer tus derechos generales de acceso integral, rectificación o supresión,
          consultá la <Link href="/legal/privacidad#derechos">Política de privacidad</Link>.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
