import type { Metadata } from "next";
import { headers } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { withDesignPackPublicFields } from "@/lib/designPack/withPublicFields";
import {
  adaptPublicConfigForRequestHost,
  publicConfigInlineScript,
  readServerPublicConfig,
} from "@/lib/runtimePublicConfig";
import { randomUuidPolyfillInlineScript } from "@/lib/safeRandomUuid";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "DOM CONTROL",
  description: "Residential complex management — DOM CONTROL V1.0.0",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
};

export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const h = await headers();
  const publicCfg = adaptPublicConfigForRequestHost(
    withDesignPackPublicFields(readServerPublicConfig()),
    h.get("x-forwarded-host") || h.get("host"),
    h.get("x-forwarded-proto"),
  );
  return (
    <html
      lang="ru"
      className={`${geistSans.variable} ${geistMono.variable} h-full scroll-smooth antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: randomUuidPolyfillInlineScript(),
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: publicConfigInlineScript(publicCfg),
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
