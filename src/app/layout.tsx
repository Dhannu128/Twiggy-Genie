import type { Metadata, Viewport } from "next";
import { Anek_Devanagari, Anek_Latin } from "next/font/google";
import type { ReactNode } from "react";
import { RESTORE_THEME } from "@/lib/theme";
import "./globals.css";

// Two cuts of one Indian type family, so English and Hindi replies look like one voice.
const latin = Anek_Latin({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--font-latin" });
const devanagari = Anek_Devanagari({ subsets: ["devanagari"], variable: "--font-devanagari" });

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Say what you feel like eating. Genie finds it, checks it against your diet and allergies, and orders after your yes.",
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#1c1118" }] };

export default function RootLayout({ children }: { children: ReactNode }) {
  // The script sets data-theme before React wakes up, so React is told not to mind the difference.
  return (
    <html lang="en" className={`${latin.variable} ${devanagari.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: RESTORE_THEME }} /></head>
      <body>{children}</body>
    </html>
  );
}
