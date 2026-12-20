// Listen only while the authenticated inbox is mounted.
export function bindInboxRefresh(
  page: Pick<Window, "addEventListener" | "removeEventListener">,
  doc: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">,
  refresh: (reconnected: boolean) => void,
) {
  const visible = () => { if (doc.visibilityState === "visible") refresh(false); };
  let deferredReconnect = false;
  const onVisible = () => {
    if (doc.visibilityState !== "visible") return;
    if (deferredReconnect) {
      deferredReconnect = false;
      refresh(true);
    } else visible();
  };
  const online = () => {
    if (doc.visibilityState === "visible") refresh(true);
    else deferredReconnect = true;
  };
  page.addEventListener("focus", onVisible);
  page.addEventListener("pageshow", onVisible);
  page.addEventListener("online", online);
  doc.addEventListener("visibilitychange", onVisible);
  visible();
  return () => {
    page.removeEventListener("focus", onVisible);
    page.removeEventListener("pageshow", onVisible);
    page.removeEventListener("online", online);
    doc.removeEventListener("visibilitychange", onVisible);
  };
}
