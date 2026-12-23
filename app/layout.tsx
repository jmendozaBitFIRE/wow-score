import type { Metadata } from "next";
import { Syne, DM_Sans } from "next/font/google";
import "./globals.css";
import { ToastProvider } from "@/components/ui/toast";
import { SITE_URL } from "@/lib/site";
import { getGtmId } from "@/lib/gtm";
import { Analytics } from "@/components/analytics/Analytics";

const syne = Syne({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  display: "swap",
});

const dmSans = DM_Sans({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  // Base para las URLs de los metadatos (imagen para redes, canónicas). La
  // imagen sale de app/opengraph-image.png y aplica a todas las páginas.
  metadataBase: new URL(SITE_URL),
  title: "WOW Score",
  description:
    "Analiza y puntúa tus creatividades publicitarias en 10 dimensiones con la Fórmula WOW Score.",
  applicationName: "WOW Score",
  // Sin título ni descripción: cada página usa los suyos.
  openGraph: { type: "website", siteName: "WOW Score", locale: "es_MX" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${syne.variable} ${dmSans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ToastProvider>{children}</ToastProvider>
        <Analytics gtmId={getGtmId()} />
      </body>
    </html>
  );
}
