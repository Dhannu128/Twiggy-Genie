import type { UIMessage } from "ai";

/** What the user typed, with the apostrophes that phones and quick typing change or leave out: "dont" is "don't". */
export const userText = (message: UIMessage): string =>
  message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").normalize("NFC").replaceAll("’", "'")
    .replace(/\b(do|does|is|are|ca|wo|should)nt\b/gi, "$1n't").replace(/\bim\b/gi, "I'm").replace(/\bive\b/gi, "I've");
