import type { Metadata, Viewport } from "next"
import { Inter, Manrope } from "next/font/google"
import "./globals.css"
import { Header } from "@/components/header"
import { Footer } from "@/components/footer"
import { TelloyaAnalyticsRoot } from "@/components/analytics-root"
import { readTelloyaGaMeasurementId } from "@/lib/analytics"
import { getCustomerPortalHref } from "@/lib/customer-portal"
import {
  brandColors,
  brandDescription,
  brandName,
  brandSiteUrl,
  defaultTitle,
  titleTemplate,
} from "@/lib/brand"

function trimEnv(value: string | undefined) {
  return value?.trim() ?? ""
}

function isSitePublicForMetadata() {
  return trimEnv(process.env.VERCEL_ENV) === "production" && trimEnv(process.env.TELLOYA_LAUNCHED) === "true"
}

const bodyFont = Inter({ subsets: ["latin"], variable: "--font-body" })
const displayFont = Manrope({ subsets: ["latin"], variable: "--font-display" })

export const metadata: Metadata = {
  metadataBase: new URL(brandSiteUrl),
  applicationName: brandName,
  title: {
    default: defaultTitle,
    template: titleTemplate,
  },
  description: brandDescription,
  icons: {
    icon: [
      { url: "/brand/telloya-favicon.ico", sizes: "any", type: "image/x-icon" },
      { url: "/brand/telloya-icon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/brand/telloya-icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/telloya-icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      { url: "/brand/telloya-icon-180.png", sizes: "180x180", type: "image/png" },
    ],
  },
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    locale: "en_GB",
    siteName: brandName,
    title: defaultTitle,
    description: brandDescription,
    url: "/",
    images: [{ url: "/brand/telloya-social-share.webp", width: 1200, height: 675, alt: "Telloya Connected T logo" }],
  },
  twitter: {
    card: "summary_large_image",
    title: defaultTitle,
    description: brandDescription,
  },
  robots: isSitePublicForMetadata()
    ? { index: true, follow: true }
    : { index: false, follow: false, noarchive: true },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0a6e3c",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" data-scroll-behavior="smooth">
      <body className={`${bodyFont.variable} ${displayFont.variable}`}>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <Header accountHref={getCustomerPortalHref()} />
        <main id="main-content" tabIndex={-1}>{children}</main>
        <Footer deploymentEnvironment={process.env.VERCEL_ENV} />
        <TelloyaAnalyticsRoot
          measurementId={readTelloyaGaMeasurementId()}
          deploymentEnvironment={process.env.VERCEL_ENV}
        />
      </body>
    </html>
  )
}
