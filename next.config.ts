import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Host exacto del proyecto de Supabase (no "*.supabase.co": así ningún otro
// proyecto de Supabase entra en la lista de orígenes permitidos).
function supabaseOrigin(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
  } catch {
    return "https://*.supabase.co";
  }
}

const supabase = supabaseOrigin();
const supabaseWs = supabase.replace(/^http/, "ws");

// Content Security Policy. Orígenes permitidos:
// - Stripe (js.stripe.com, checkout, hooks, api)
// - Supabase (API y realtime del proyecto)
// - YouTube (video del tutorial, youtube-nocookie)
// - Google Tag Manager / GA4
// - vercel.live (barra de comentarios en deployments de preview)
// Next.js inyecta scripts en línea sin nonce en páginas estáticas, por eso
// script-src lleva 'unsafe-inline'. En desarrollo React necesita 'unsafe-eval'.
const csp = [
  `default-src 'self'`,
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://js.stripe.com https://www.googletagmanager.com https://tagmanager.google.com https://vercel.live`,
  `style-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://tagmanager.google.com https://fonts.googleapis.com`,
  `img-src 'self' data: blob: ${supabase} https://*.stripe.com https://i.ytimg.com https://www.googletagmanager.com https://ssl.gstatic.com https://www.gstatic.com https://*.google-analytics.com https://*.analytics.google.com https://*.g.doubleclick.net https://www.google.com https://vercel.com https://vercel.live`,
  `font-src 'self' data: https://fonts.gstatic.com https://vercel.live`,
  `connect-src 'self' ${supabase} ${supabaseWs} https://api.stripe.com https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://*.g.doubleclick.net https://vercel.live wss://ws-us3.pusher.com`,
  `frame-src https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com https://www.youtube-nocookie.com https://www.youtube.com https://www.googletagmanager.com https://vercel.live`,
  `media-src 'self' blob:`,
  `worker-src 'self' blob:`,
  `object-src 'none'`,
  `base-uri 'self'`,
  `form-action 'self' https://checkout.stripe.com`,
  `frame-ancestors 'none'`,
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // Todas las imágenes de Supabase se sirven por /api/image (unoptimized), así
  // que no se permite optimizar imágenes remotas: nadie puede usar el
  // optimizador de Vercel con imágenes de otros dominios.
  images: {
    remotePatterns: [],
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
