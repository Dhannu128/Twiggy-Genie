"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceLanguage = "en-IN" | "hi-IN";

/**
 * Speech in and out with the browser's own engines, so there is no extra key or cost.
 * Words arrive while the person is still talking, and nothing is sent: a misheard "yes" must not order food.
 */
export function useVoice(language: VoiceLanguage, onHeard: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognition = useRef<any>(null);

  useEffect(() => {
    setSupported("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
    return () => { recognition.current?.abort(); window.speechSynthesis?.cancel(); };
  }, []);

  /** Ends both the listening and the talking. A late result must not land in the box after its message was sent. */
  const quiet = useCallback(() => {
    if (recognition.current) recognition.current.onresult = null;
    recognition.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);

  const toggle = useCallback(() => {
    if (listening) { recognition.current?.stop(); return; }
    quiet();
    const w = window as any;
    const r = new (w.SpeechRecognition ?? w.webkitSpeechRecognition)();
    r.lang = language;
    r.interimResults = true;
    r.onresult = (event: any) => onHeard([...event.results].map((result: any) => result[0].transcript).join(""));
    r.onerror = (event: any) => event.error !== "aborted" && setError(event.error === "not-allowed" ? "Allow the microphone in your browser to speak to Genie." : "Genie did not catch that. Try again.");
    r.onend = () => setListening(false);
    recognition.current = r;
    setError("");
    setListening(true);
    r.start();
  }, [language, listening, onHeard, quiet]);

  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, "").replaceAll("₹", "rupees "));
    // Genie answers in the language it was spoken to, which may not be the one picked for the microphone.
    speech.lang = /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : language;
    window.speechSynthesis.speak(speech);
  }, [language]);

  return { supported, listening, error, toggle, speak, quiet };
}
