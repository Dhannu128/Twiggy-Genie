import { useEffect, useRef, type MouseEvent } from "react";

const dishIn = (label: string) => label.replace(/^(Add|Remove|One less|One more) /, "");

/**
 * Buttons that change the thali switch off while the server answers, and "Add" then turns into plus and minus.
 * The browser drops the keyboard's place on the page each time. This puts it back on the same dish.
 */
export function useKeepFocus<T extends HTMLElement>(busy: boolean) {
  const area = useRef<T>(null);
  const pressed = useRef<string | null>(null);
  useEffect(() => {
    if (busy || pressed.current === null) return;
    const label = pressed.current;
    pressed.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const buttons = [...(area.current?.querySelectorAll("button") ?? [])];
    const sameDish = buttons.filter((b) => dishIn(b.getAttribute("aria-label") ?? "") === dishIn(label) && label !== "");
    const less = /^(Remove|One less) /.test(label);
    const next = (less ? sameDish[0] : sameDish.at(-1)) ?? area.current?.querySelector<HTMLElement>("h2[tabindex]") ?? buttons[0];
    next?.focus({ preventScroll: true });
  });
  return {
    ref: area,
    onClickCapture: (event: MouseEvent) => {
      const button = (event.target as Element).closest("button");
      if (button) pressed.current = button.getAttribute("aria-label") ?? "";
    },
  };
}
