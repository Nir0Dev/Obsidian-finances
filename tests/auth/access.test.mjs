import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let server;
let baseUrl;
let startupLog = "";

function diagnostics() {
  return startupLog.split(/\r?\n/).filter((line) => !/pk_|sk_|secret|token|key=/i.test(line)).slice(-14).join("\n");
}

before(async () => {
  const reservation = createServer();
  await new Promise((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, "127.0.0.1", resolve);
  });
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));

  baseUrl = `http://localhost:${port}`;
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-H", "localhost", "-p", String(port)], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  for (const stream of [server.stdout, server.stderr]) {
    stream.on("data", (chunk) => {
      startupLog = `${startupLog}${chunk}`.slice(-1500);
    });
  }

  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Next.js terminó antes de iniciar las pruebas (código ${server.exitCode}): ${startupLog}`);
    try {
      const response = await fetch(`${baseUrl}/icon.svg`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {
      // El servidor todavía está iniciando.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Next.js no respondió a tiempo: ${startupLog}`);
});

after(() => server?.kill());

test("la portada, autenticación y toda la sección legal V1 son públicas sin sesión", async () => {
  for (const route of [
    "/",
    "/sign-in",
    "/sign-up",
    "/legal",
    "/legal/terminos",
    "/legal/privacidad",
    "/legal/cookies",
    "/legal/inteligencia-artificial",
  ]) {
    const response = await fetch(`${baseUrl}${route}`, { redirect: "manual" });
    assert.equal(response.status, 200, `${route} debe permanecer pública\n${diagnostics()}`);
  }

  // Las rutas de hoja de ruta V2/V3 no deben existir ni publicarse en V1.
  for (const futureRoute of ["/legal/whatsapp", "/legal/conexiones"]) {
    const response = await fetch(`${baseUrl}${futureRoute}`, { redirect: "manual" });
    assert.equal(response.status, 404, `${futureRoute} no debe existir en V1\n${diagnostics()}`);
  }

  // Portada y registro muestran enlaces legales antes de recolectar datos; /sign-up muestra ambas casillas sin DNI ni fecha de nacimiento.
  const homeHtml = await (await fetch(`${baseUrl}/`)).text();
  assert.match(homeHtml, /href="\/legal"/);
  assert.match(homeHtml, /href="\/legal\/terminos"/);
  assert.match(homeHtml, /href="\/legal\/privacidad"/);

  const signUpHtml = await (await fetch(`${baseUrl}/sign-up`)).text();
  assert.match(signUpHtml, /Declaro tener 18 años o más/);
  assert.match(signUpHtml, /Política de privacidad/);
  assert.match(signUpHtml, /Términos y condiciones/);
  assert.doesNotMatch(signUpHtml, /name="(?:dni|birth|fecha_nacimiento)"/i);

  // Privacidad incluye la leyenda oficial de la AAIP (art. 3 Res. 14/2018) y plazos legales.
  const privacyHtml = await (await fetch(`${baseUrl}/legal/privacidad`)).text();
  assert.match(privacyHtml, /LA AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA/);
  assert.match(privacyHtml, /10 días corridos/);
  assert.match(privacyHtml, /5 días hábiles/);
});

test("/login redirige a /sign-in", async () => {
  for (const [route, expected] of [
    ["/login", "/sign-in"],
    ["/login?redirect_url=%2Fdashboard", "/sign-in?redirect_url=%2Fdashboard"],
  ]) {
    const response = await fetch(`${baseUrl}${route}`, { redirect: "manual" });
    assert.ok(response.status >= 300 && response.status < 400, `${route} debe redirigir\n${diagnostics()}`);
    const location = response.headers.get("location");
    assert.ok(location, `${route} necesita una ubicación de redirección`);
    const target = new URL(location, baseUrl);
    assert.equal(`${target.pathname}${target.search}`, expected, `${route} debe redirigir a ${expected}`);
  }
});

test("el dashboard y sus subrutas redirigen sin sesión", async () => {
  for (const route of ["/dashboard", "/dashboard/accounts", "/dashboard/alerts", "/dashboard/fixed-expenses", "/dashboard/goals", "/dashboard/categories", "/dashboard/settings", "/dashboard/settings/data/export", "/dashboard/settings/data/template", "/dashboard/transactions", "/dashboard/transactions?tipo=traspaso", "/dashboard/transfers", "/dashboard/otra-ruta"]) {
    const response = await fetch(`${baseUrl}${route}`, {
      redirect: "manual",
      headers: { accept: "text/html" },
    });
    assert.ok(response.status >= 300 && response.status < 400, `${route} debe redirigir`);
    const location = response.headers.get("location");
    assert.ok(location, `${route} necesita una ubicación de redirección`);
    assert.ok(
      ["/sign-in", "/v1/client/handshake"].includes(new URL(location, baseUrl).pathname),
      `la redirección debe iniciar el flujo de ingreso de Clerk\n${diagnostics()}`,
    );
    assert.ok(!(await response.text()).includes("Resumen financiero"), "el contenido privado no debe salir en la respuesta");
  }
});

test("la PWA sirve su manifiesto e iconos y protege las rutas de notificaciones", async () => {
  const request = (route, options = {}) => fetch(baseUrl + route, { redirect: "manual", signal: AbortSignal.timeout(10000), ...options });
  const manifest = await request("/manifest.webmanifest");
  assert.equal(manifest.status, 200);
  const metadata = await manifest.json();
  assert.equal(metadata.display, "standalone");
  assert.equal(metadata.start_url, "/dashboard");
  for (const icon of metadata.icons) {
    const result = await request(icon.src);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("content-type"), /image\/png/);
  }
  const worker = await request("/obsidian-worker.js");
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("cache-control"), /no-store/);
  for (const route of ["/api/push", "/api/push/cron"]) {
    const result = await request(route);
    assert.equal(result.status, 401, route + " no debe aceptar la solicitud anónima\n" + diagnostics());
  }
});

test("la portada anuncia el favicon de Obsidian y sirve ambos formatos sin sesión", async () => {
  const page = await fetch(baseUrl);
  const links = [...(await page.text()).matchAll(/<link\b[^>]*>/gi)].map(([tag]) => tag);
  const icon = links.find(tag => tag.includes('rel="icon"') && tag.includes('href="/favicon.ico'));
  assert.ok(icon, "La portada debe anunciar /favicon.ico");
  const res = await fetch(new URL(icon.match(/href="([^"]+)"/)[1], baseUrl), { redirect: "manual" });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /image\/(?:x-icon|vnd\.microsoft\.icon)/i);
  const bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(bytes.readUInt16LE(2), 1);
  assert.ok(bytes.readUInt16LE(4) >= 2);
});
