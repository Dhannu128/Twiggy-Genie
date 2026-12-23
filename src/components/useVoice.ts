"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceLanguage = "en-IN" | "hi-IN";

/** Speech in and out with the browser's own engines, so there is no extra key or cost. */
export function useVoice(language: VoiceLanguage, onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognition = useRef<any>(null);

  useEffect(() => {
    setSupported("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
    return () => { recognition.current?.abort(); window.speechSynthesis?.cancel(); };
  }, []);

  const toggle = useCallback(() => {
    if (listening) { recognition.current?.stop(); return; }
    window.speechSynthesis?.cancel();
    const w = window as any;
    const r = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)();
    r.lang = language;
    r.onresult = (event: any) => onHeard(event.results[0][0].transcript);
    r.onerror = (event: any) => setError(event.error === "not-allowed" ? "Allow the microphone in your browser to speak to Genie." : "Genie did not catch that. Try again.");
    r.onend = () => setListening(false);
    recognition.current = r;
    setError("");
    setListening(true);
    r.start();
  }, [language, listening, onHeard]);

  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, "").replaceAll("₹", "rupees "));
    speech.lang = language;
    window.speechSynthesis.speak(speech);
  }, [language]);

  return { supported, listening, error, toggle, speak };
}
