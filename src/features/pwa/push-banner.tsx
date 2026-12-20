"use client";

import { useUser } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";
import { Surface } from "@/components/surface";
import {
  decodeBase64UrlKey,
  describePushError,
  disconnectPushDevice,
  pushAction,
  PushActionError,
  readPushOwner,
  subscriptionMatchesKey,
  writePushOwner,
} from "./push-device";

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

  const ensureWorker = useCallback(() => {
    worker.current ??= navigator.serviceWorker.register("/obsidian-worker.js")
      .then(() => navigator.serviceWorker.ready)
      .catch((error: unknown) => {
        worker.current = null;
        throw error;
      });
    return worker.current;
  }, []);

  useEffect(() => {
    let live = true;
    let enabled = false;
    const sync = async () => {
      if (!live || !enabled) return;
      setStandalone(isInstalled());
      setApple(isAppleMobile());
      setPermission(pushSupported() ? Notification.permission : "unsupported");
      if (!pushSupported() || (isAppleMobile() && !isInstalled())) return;
      try {
        const reg = await ensureWorker();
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
  }, [ensureWorker]);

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
        if (allowed === "denied") {
          setFeedback("El permiso de notificaciones fue rechazado. Habilitalo desde los ajustes del navegador o del dispositivo.");
          return;
        }
        if (allowed !== "granted") {
          setFeedback("No se concedió el permiso de notificaciones. Podés volver a intentarlo cuando quieras.");
          return;
        }
      }
      const registration = await Promise.race([
        ensureWorker(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Worker timeout")), 7000)),
      ]);
      let subscription = await registration.pushManager.getSubscription();
      if (kind === "subscribe") {
        const subscribe = () => registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeBase64UrlKey(key),
        });
        if (subscription && !subscriptionMatchesKey(subscription, key)) {
          await subscription.unsubscribe().catch(() => {});
          subscription = null;
        }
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
        setFeedback("Permiso concedido y dispositivo registrado. Enviá una prueba para confirmar la recepción.");
      } else if (kind === "unsubscribe") {
        await disconnectPushDevice(true);
        setActive(false);
        setFeedback("Desactivaste las notificaciones en este dispositivo.");
      } else if (subscription) {
        await pushAction("test", subscription);
        setFeedback("Envío de prueba aceptado por el servicio de notificaciones. Si no aparece en unos segundos, revisá el modo No molestar y los permisos del sistema.");
      } else {
        setActive(false);
        setFeedback("Este dispositivo no tiene una suscripción activa. Volvé a activar las notificaciones.");
      }
    } catch (error) {
      if (error instanceof PushActionError && (error.status === 409 || error.status === 410)) {
        setActive(false);
      }
      setFeedback(describePushError(kind, error));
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
        <h2 id="mobile-push-title" className="text-lg">Recibí alertas en este dispositivo</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">{active
          ? "Este dispositivo está registrado para recibir recordatorios de vencimientos."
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
