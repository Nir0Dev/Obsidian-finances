import type { MouseEvent } from "react";

export function closeDialogOnBackdropClick(
  event: MouseEvent<HTMLDialogElement>,
) {
  if (event.target !== event.currentTarget) return;

  const dialog = event.currentTarget;
  const bounds = dialog.getBoundingClientRect();
  const outside =
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom;

  if (outside) dialog.close();
}
