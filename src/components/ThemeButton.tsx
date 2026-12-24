"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

/** Dark until the person chooses. */
export function ThemeButton() {
  const [dark, setDark] = useState(true);
  useEffect(() => { setDark(document.documentElement.dataset.theme === "dark"); }, []);
  function toggle() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* A private window may refuse. The theme then lasts until the page closes. */ }
    setDark(!dark);
  }
  return <button className="link theme" onClick={toggle} aria-label={dark ? "Use the light theme" : "Use the dark theme"}>{dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}</button>;
}
