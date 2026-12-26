import Link from "next/link";
import type { Metadata } from "next";
import { Surface } from "@/components/surface";
import { getLegalConfig, getLegalDocument } from "@/features/legal/config";
import {
  LegalControllerCard,
  LegalDocumentLayout,
  type LegalTocItem,
} from "@/features/legal/legal-document-layout";

const doc = getLegalDocument("terminos");

export const metadata: Metadata = {
  title: doc.title,
  description: doc.summary,
};

const toc: readonly LegalTocItem[] = [
  { id: "responsable", label: "Responsable y alcance del servicio" },
  { id: "naturaleza", label: "Qué hace y qué NO hace Obsidian Finances" },
  { id: "edad", label: "Requisito de edad (18+)" },
  { id: "registro", label: "Registro, cuenta y seguridad" },
  { id: "gratuidad", label: "Gratuidad del servicio" },
  { id: "usos", label: "Usos permitidos y prohibidos" },
  { id: "propiedad", label: "Propiedad intelectual y titularidad de tus datos" },
  { id: "disponibilidad", label: "Disponibilidad y mantenimiento" },
  { id: "exactitud", label: "Exactitud de datos, cálculos y proyecciones" },
  { id: "suspension", label: "Suspensión y eliminación de cuenta" },
  { id: "modificaciones", label: "Modificaciones de estos Términos" },
  { id: "legislacion", label: "Legislación aplicable y derechos irrenunciables" },
];

export default function LegalTermsPage() {
  const config = getLegalConfig();

  return (
    <LegalDocumentLayout
      document={doc}
      lead="Estos Términos y condiciones regulan el acceso y uso de la aplicación web Obsidian Finances, una herramienta gratuita de registro y organización de finanzas personales destinada a personas mayores de 18 años."
      toc={toc}
    >
      <section id="responsable">
        <h2>1. Responsable y alcance del servicio</h2>
        <p>
          Obsidian Finances es operada por una persona humana responsable en la{" "}
          <strong>{config.jurisdiction}</strong>. Al crear una cuenta o utilizar las funciones
          privadas de la aplicación, declarás que leíste estos Términos y la{" "}
          <Link href="/legal/privacidad">Política de privacidad</Link>.
        </p>
        <div className="mt-4">
          <LegalControllerCard />
        </div>
      </section>

      <section id="naturaleza">
        <h2>2. Qué hace y qué NO hace Obsidian Finances</h2>
        <p>
          Obsidian Finances es exclusivamente una herramienta digital de registro, organización y
          visualización personal de cuentas, ingresos, gastos, traspasos, tarjetas de crédito,
          gastos fijos y objetivos de ahorro cargados por vos.
        </p>
        <Surface className="mt-3 p-4 sm:p-5">
          <p className="text-sm font-semibold text-[var(--ink)]">
            Alcance y límites esenciales de la aplicación
          </p>
          <ul className="mt-2">
            <li>
              <strong>No custodia ni recibe fondos:</strong> Obsidian Finances no es un banco,
              billetera virtual, entidad financiera ni proveedor de servicios de pago (PSP).
            </li>
            <li>
              <strong>No ejecuta transferencias ni pagos reales:</strong> registrar un movimiento,
              un traspaso entre cuentas propias o el pago de un gasto fijo o tarjeta únicamente
              actualiza tu registro interno en la aplicación.
            </li>
            <li>
              <strong>No solicita credenciales bancarias:</strong> nunca te vamos a pedir claves de
              homebanking, PIN, códigos de seguridad (CVV), tokens ni contraseñas de bancos o
              billeteras.
            </li>
            <li>
              <strong>No garantiza resultados económicos ni brinda asesoramiento profesional:</strong>{" "}
              ninguna pantalla, gráfico, proyección, alerta ni respuesta del asistente con IA
              constituye asesoramiento financiero, contable, tributario, legal o de inversión.
            </li>
          </ul>
        </Surface>
      </section>

      <section id="edad">
        <h2>3. Requisito de edad</h2>
        <p>
          El servicio está dirigido exclusivamente a personas humanas{" "}
          <strong>mayores de 18 años</strong> con capacidad legal para contratar. Al registrarte o
          confirmar tu acceso, debés marcar expresamente la declaración de mayoría de edad. No
          solicitamos DNI ni fecha de nacimiento para crear una cuenta. Si tomamos conocimiento de
          que una persona menor de 18 años creó una cuenta, podremos suspenderla y suprimir los
          datos asociados.
        </p>
      </section>

      <section id="registro">
        <h2>4. Registro, cuenta y seguridad</h2>
        <p>
          El acceso al espacio privado requiere una cuenta gestionada mediante{" "}
          <strong>Clerk</strong> (proveedor de autenticación). Sos responsable de mantener la
          confidencialidad de tus credenciales, activar buenas prácticas de seguridad y cerrar
          sesión si usás dispositivos compartidos.
        </p>
        <p>
          Por nuestra parte, aplicamos medidas técnicas de aislamiento por usuario (políticas de
          seguridad por fila en base de datos, conexiones cifradas y confirmaciones reforzadas para
          operaciones destructivas). Si sospechás un acceso no autorizado, cambiá tu contraseña
          desde Mi cuenta y escribinos a través del canal de privacidad.
        </p>
      </section>

      <section id="gratuidad">
        <h2>5. Gratuidad del servicio</h2>
        <p>
          En esta versión (V1), el acceso y uso de Obsidian Finances es{" "}
          <strong>totalmente gratuito</strong>. No cobramos abonos, comisiones ni suscripciones. Si
          en el futuro se incorporaran funciones pagas opcionales o cambios en la modalidad de
          acceso, se informará con antelación clara y nunca se aplicarán cargos automáticos ni
          retroactivos sin tu contratación expresa previa.
        </p>
      </section>

      <section id="usos">
        <h2>6. Usos permitidos y prohibidos</h2>
        <p>Podés usar Obsidian Finances para administrar y analizar tus propias finanzas personales.</p>
        <p>No está permitido:</p>
        <ul>
          <li>
            Utilizar la aplicación con fines ilícitos, fraudulentos o para almacenar datos de
            terceros sin legitimación.
          </li>
          <li>
            Intentar acceder a cuentas o registros de otras personas, eludir controles de seguridad,
            realizar ingeniería inversa abusiva o sobrecargar la infraestructura mediante scripts o
            automatizaciones no autorizadas.
          </li>
          <li>
            Suplantar la identidad de otra persona o falsear la declaración de mayoría de edad.
          </li>
          <li>
            Cargar información sensible innecesaria para la finalidad de la app (como contraseñas
            bancarias, números completos de tarjeta o códigos de seguridad) en notas o mensajes.
          </li>
        </ul>
      </section>

      <section id="propiedad">
        <h2>7. Propiedad intelectual y titularidad de tus datos</h2>
        <p>
          El código, diseño visual, textos, gráficos y la marca <strong>Obsidian Finances</strong>{" "}
          pertenecen a su titular o se utilizan bajo sus respectivas licencias (por ejemplo, íconos
          de terceros con licencia abierta). Te otorgamos una licencia personal, gratuita, no
          exclusiva y revocable para usar la interfaz web conforme a estos Términos.
        </p>
        <p>
          <strong>Tus datos financieros son tuyos:</strong> conservás todos los derechos sobre la
          información que cargás en tu cuenta. Podés exportarla en los formatos disponibles en
          Ajustes o solicitar tu acceso integral conforme a la{" "}
          <Link href="/legal/privacidad#derechos">Política de privacidad</Link>.
        </p>
      </section>

      <section id="disponibilidad">
        <h2>8. Disponibilidad y mantenimiento</h2>
        <p>
          Trabajamos de forma razonable para mantener la aplicación disponible y actualizada, pero
          pueden producirse interrupciones por mantenimiento técnico, actualizaciones de seguridad,
          fallas de conectividad o incidentes en proveedores externos de infraestructura (como
          Vercel, Supabase, Clerk, DolarAPI u OpenRouter).
        </p>
        <p>
          Te recomendamos descargar periódicamente respaldos de tus movimientos si llevás registros
          críticos para tu organización personal.
        </p>
      </section>

      <section id="exactitud">
        <h2>9. Exactitud de datos, cálculos y proyecciones</h2>
        <p>
          Los saldos, totales mensuales, vencimientos, cupos de tarjetas y ritmos de ahorro
          mostrados por Obsidian Finances se calculan a partir de los datos que vos registrás o
          importás.
        </p>
        <ul>
          <li>
            <strong>Importaciones de extractos:</strong> cuando importás archivos CSV, Excel o PDF
            convertidos a la plantilla, sos responsable de revisar la vista previa antes de confirmar
            la carga.
          </li>
          <li>
            <strong>Cotizaciones de dólar:</strong> las conversiones estimadas en ARS/USD usan
            cotizaciones públicas provistas por DolarAPI, con carácter meramente informativo; pueden
            diferir del tipo de cambio efectivo de tu banco o quedar temporalmente desactualizadas
            (en cuyo caso la interfaz te lo advertirá).
          </li>
          <li>
            <strong>Asistente con IA (piloto cerrado opcional):</strong> las respuestas generadas o
            clasificaciones sugeridas pueden contener errores de interpretación. Verificá siempre
            los movimientos registrados y recordá que no reemplazan el criterio humano ni el
            asesoramiento profesional.
          </li>
        </ul>
      </section>

      <section id="suspension">
        <h2>10. Suspensión y eliminación de cuenta</h2>
        <p>
          Podés dejar de usar Obsidian Finances y eliminar tu cuenta en cualquier momento desde{" "}
          <strong>Ajustes › Borrar datos y cuenta</strong>, o solicitando la supresión por el
          canal de privacidad detallado en la{" "}
          <Link href="/legal/privacidad#derechos">Política de privacidad</Link>.
        </p>
        <p>
          Asimismo, podremos suspender o cancelar una cuenta de forma proporcionada ante un
          incumplimiento grave de estos Términos, riesgo concreto para la seguridad del servicio o
          requerimiento de autoridad competente. Salvo urgencia de seguridad o prohibición legal,
          procuraremos notificarte previamente y permitirte resguardar tus registros.
        </p>
      </section>

      <section id="modificaciones">
        <h2>11. Modificaciones de estos Términos</h2>
        <p>
          Podemos actualizar estos Términos para reflejar mejoras técnicas, nuevas funcionalidades o
          cambios normativos. Cada versión publica su número de versión y fecha de vigencia.
        </p>
        <p>
          Cuando se realicen <strong>cambios sustanciales</strong>, informaremos a las personas
          usuarias existentes dentro de la aplicación y volveremos a solicitar una aceptación
          expresa antes de continuar utilizando el espacio privado. Aunque decidas no aceptar una
          nueva versión, siempre mantendrás acceso público a estos documentos y a las vías para
          ejercer tus derechos de acceso o supresión de datos.
        </p>
      </section>

      <section id="legislacion">
        <h2>12. Legislación aplicable y derechos irrenunciables</h2>
        <p>
          Estos Términos se rigen por las leyes de la <strong>República Argentina</strong>,
          incluyendo la Ley N° 25.326 de Protección de los Datos Personales, el Código Civil y
          Comercial de la Nación y, en todo cuanto resulte aplicable según la relación de uso, la
          Ley N° 24.240 de Defensa del Consumidor y sus normas complementarias.
        </p>
        <p>
          <strong>Derechos irrenunciables:</strong> ninguna disposición de estos Términos podrá
          interpretarse como una renuncia a derechos que la legislación argentina reconoce como
          irrenunciables, ni como una dispensa de responsabilidad por dolo o culpa grave del
          responsable. Ante cualquier controversia, prevalecerán las normas de orden público y la
          jurisdicción competente conforme a derecho.
        </p>
      </section>
    </LegalDocumentLayout>
  );
}
