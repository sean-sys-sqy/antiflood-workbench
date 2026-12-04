import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import "./globals.css";
import { I18nProvider } from "@/i18n/context";

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-serif",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Antiflood Workbench — IbF & VisRisk Command HUD",
  description:
    "Open-source participatory urban flood AI workbench with Impact-Based Forecasting (IbF), Visualizing Risk (VisRisk), and pluggable sovereign AI triage.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${ibmPlexSans.variable} ${newsreader.variable} ${ibmPlexMono.variable}`}
    >
      <body className="antialiased bg-[var(--bg-canvas)] text-[var(--text-primary)] font-sans">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
