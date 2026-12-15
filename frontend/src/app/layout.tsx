import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
import "@/styles/globals.css";

import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { Providers } from "@/components/providers";
import { ServiceWorkerRegister } from "@/components/service-worker-register";
import { SkipLink } from "@/components/ui/skip-link";
import { locales, type Locale } from "@/lib/i18n/dictionaries";

// Runs before the first paint for readers whose choice predates the preference cookies.
const PRE_PAINT = `try{var d=document.documentElement,s=localStorage,t=s.getItem("daris.theme"),l=s.getItem("daris.locale");if(t==="dark"||t==="light")d.dataset.theme=t;if(l==="en"||l==="ru"||l==="kk")d.lang=l}catch(e){}`;

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  ),
  title: {
    default: "DärisAI — Make understanding visible",
    template: "%s · DärisAI",
  },
  description:
    "A local-first classroom signal layer. Students speak up without interrupting; lecturers see the moment a room loses the thread.",
  applicationName: "DärisAI",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/daris-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/daris-apple-touch.png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "DärisAI",
    statusBarStyle: "default",
  },
  openGraph: {
    title: "DärisAI — Make understanding visible",
    description:
      "Local-first classroom intelligence. No student accounts.",
    type: "website",
    images: [
      {
        url: "/social-preview.png",
        width: 1280,
        height: 640,
        alt: "DärisAI — Make understanding visible",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "DärisAI — Make understanding visible",
    description:
      "Local-first classroom intelligence. No student accounts.",
    images: ["/social-preview.png"],
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EAF2EF" },
    { media: "(prefers-color-scheme: dark)", color: "#122C34" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const store = await cookies();
  const storedLocale = store.get("daris.locale")?.value;
  const locale: Locale = (locales as readonly string[]).includes(storedLocale ?? "") ? (storedLocale as Locale) : "en";
  const theme = store.get("daris.theme")?.value === "dark" ? "dark" : "light";
  return (
    <html lang={locale} data-theme={theme} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT }} />
      </head>
      <body>
        <Providers initialLocale={locale} initialTheme={theme}>
          <SkipLink />
          <ServiceWorkerRegister />
          {children}
        </Providers>
      </body>
    </html>
  );
}
