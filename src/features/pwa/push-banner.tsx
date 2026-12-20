"use client";

import { useUser } from "@clerk/nextjs";
import { useEffect, useRef, useState } from "react";
import { Surface } from "@/components/surface";
import { disconnectPushDevice, pushAction, PushActionError, readPushOwner, writePushOwner } from "./push-device";

type InstallPrompt = Event & { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type InstallWindow = Window & { obsidianInstall?: InstallPrompt };
type Permission = NotificationPermission | "unsupported";
const installWindow = () => window as InstallWindow;
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const pushSupported = () => window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export function PushAccountGuard() {
  const { user, isLoaded } = useUser();
  const userId = user?.id;
  useEffect(() => {
    if (!isLoaded) return;
    const owner = readPushOwner();
    if (owner && owner !== userId) void disconnectPushDevice(false).catch(() => {});
  }, [isLoaded, userId]);
  return null;
}

export function PushBanner({ userId }: { userId: string }) {
  const [key, setKey] = useState<string | null>(null);
  const [permission, setPermission] = useState<Permission>("unsupported");
  const [apple, setApple] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [active, setActive] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const worker = useRef<Promise<ServiceWorkerRegistration> | null>(null);

  useEffect(() => {
    let live = true;
    let enabled = false;
    const sync = async () => {
      if (!live || !enabled) return;
      setStandalone(isInstalled());
      setApple(isAppleMobile());
      setPermission(pushSupported() ? Notification.permission : "unsupported");
      if (!pushSupported() || (isAppleMobile() && !isInstalled())) return;
      worker.current ??= navigator.serviceWorker.register("/obsidian-worker.js")
        .then(() => navigator.serviceWorker.ready)
        .catch((error: unknown) => { worker.current = null; throw error; });
      try {
        const reg = await worker.current;
        const sub = await reg.pushManager.getSubscription();
        const on = Notification.permission === "granted" && sub
          ? (await pushAction("status", sub)).subscribed === true : false;
        if (live) setActive(on);
      } catch { if (live) setActive(false); }
    };
    const controller = new AbortController();
    void fetch("/api/push", { cache: "no-store", signal: controller.signal }).then(async (res) => {
      if (!res.ok) return;
      const config = await res.json() as { enabled?: boolean; publicKey?: string };
      if (!live || !config.enabled || !config.publicKey) return;
      enabled = true;
      setKey(config.publicKey);
      try { setHidden(sessionStorage.getItem("obsidian-install-reminder-dismissed") === "1"); } catch {}
      await sync();
    }).catch(() => {});
    window.addEventListener("appinstalled", sync);
    window.addEventListener("focus", sync);
    return () => { live = false; controller.abort(); window.removeEventListener("appinstalled", sync); window.removeEventListener("focus", sync); };
  }, []);

  async function install() {
    const prompt = installWindow().obsidianInstall;
    delete installWindow().obsidianInstall;
    if (!prompt) { setGuide(true); return; }
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === "accepted") setGuide(false);
    } catch { setGuide(true); }
  }

  async function action(kind: "subscribe" | "unsubscribe" | "test") {
    if (!key || busy || !pushSupported()) return;
    setBusy(true);
    setFeedback("");
    try {
      if (kind === "subscribe") {
        const allowed = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
        setPermission(allowed);
        if (allowed !== "granted") return;
      }
      if (!worker.current) throw new Error("No worker");
      const registration = await Promise.race([
        worker.current,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Worker timeout")), 7000)),
      ]);
      let subscription = await registration.pushManager.getSubscription();
      if (kind === "subscribe") {
        const subscribe = () => registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - key.length % 4) % 4)), char => char.charCodeAt(0)) });
        subscription ??= await subscribe();
        try { await pushAction("subscribe", subscription); }
        catch (error) {
          if (!(error instanceof PushActionError) || error.status !== 409) throw error;
          if (!await subscription.unsubscribe()) throw error;
          subscription = await subscribe();
          await pushAction("subscribe", subscription);
        }
        writePushOwner(userId);
        setActive(true);
        setFeedback("Activaste las notificaciones en este dispositivo.");
      } else if (kind === "unsubscribe") {
        await disconnectPushDevice(true);
        setActive(false);
        setFeedback("Desactivaste las notificaciones en este dispositivo.");
      } else if (subscription) {
        await pushAction("test", subscription);
        setFeedback("Enviamos una notificación de prueba.");
      }
    } catch (error) {
      if (kind === "test" && error instanceof PushActionError && error.status === 429) {
        setFeedback("Esperá dos minutos antes de enviar otra prueba.");
      } else if (kind === "test" && error instanceof PushActionError && (error.status === 409 || error.status === 410)) {
        setActive(false);
        setFeedback("El registro de este dispositivo ya no está activo. Volvé a activar las notificaciones.");
      } else if (kind === "test" && error instanceof DOMException && error.name === "TimeoutError") {
        setFeedback("El envío tardó demasiado y no pudimos confirmarlo.");
      } else {
        setFeedback("No pudimos completar la acción. Intentá de nuevo.");
      }
    } finally { setBusy(false); }
  }

  if (!key) return null;
  const installRequired = apple && !standalone;
  if (hidden && !standalone && !active) {
    return <button type="button" className="button-secondary mb-5" onClick={() => setHidden(false)}>Configurar notificaciones</button>;
  }

  return (
    <Surface className="mb-5 grid gap-3 p-5 sm:p-6" aria-labelledby="mobile-push-title">
      <div>
        <h2 id="mobile-push-title" className="text-lg">Recibí alertas en tu teléfono</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{active
          ? "Las notificaciones están activadas en este dispositivo."
          : "Recibí avisos de vencimientos aunque no tengas Obsidian abierto."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!standalone && !active && <button className="button-primary" type="button" onClick={install}>Instalar Obsidian</button>}
        {!installRequired && permission !== "unsupported" && permission !== "denied" && !active &&
          <button className={standalone ? "button-primary" : "button-secondary"} type="button" disabled={busy} onClick={() => action("subscribe")}>Activar notificaciones</button>}
        {active && <>
          <button className="button-secondary" type="button" disabled={busy} onClick={() => action("test")}>Enviar prueba</button>
          <button className="button-secondary" type="button" disabled={busy} onClick={() => action("unsubscribe")}>Desactivar en este dispositivo</button>
        </>}
        {!standalone && !active && <button className="button-secondary" type="button" onClick={() => {
          try { sessionStorage.setItem("obsidian-install-reminder-dismissed", "1"); } catch {}
          setHidden(true);
        }}>Ahora no</button>}
      </div>
      {guide && <p className="text-sm" role="status">{apple
        ? "En Safari: tocá Compartir, elegí Agregar a la pantalla de inicio y abrí Obsidian desde su ícono. Después volvé a Alertas para activar las notificaciones."
        : "Abrí el menú del navegador y elegí Instalar aplicación o Agregar a la pantalla de inicio, si aparece."}</p>}
      {!installRequired && permission === "denied" && <p className="text-sm">El permiso está bloqueado. Habilitá las notificaciones desde los ajustes del dispositivo o del navegador y volvé a abrir Alertas.</p>}
      {!installRequired && permission === "unsupported" && <p className="text-sm">Este navegador no admite notificaciones web. Podés seguir viendo tus avisos en Alertas.</p>}
      {feedback && <p className="text-sm" role="status">{feedback}</p>}
    </Surface>
  );
}
