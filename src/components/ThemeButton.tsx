"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

/** Follows the device until the person chooses. */
export function ThemeButton() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const chosen = document.documentElement.dataset.theme;
    setDark(chosen ? chosen === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
  }, []);
  function toggle() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* A private window may refuse. The theme then lasts until the page closes. */ }
    setDark(!dark);
  }
  return <button className="link theme" onClick={toggle} aria-label={dark ? "Use the light theme" : "Use the dark theme"}>{dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}</button>;
}
