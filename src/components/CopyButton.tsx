"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState<"" | "Copied" | "Select the text and copy it">("");
  async function copy() {
    try { await navigator.clipboard.writeText(text); setDone("Copied"); } catch { setDone("Select the text and copy it"); }
  }
  return <button type="button" className="link" onClick={copy}>{done === "Copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}<span aria-live="polite">{done || label}</span></button>;
}
