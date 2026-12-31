import type { Metadata } from "next"
import { headers } from "next/headers"
import { Inter, Manrope } from "next/font/google"
import { CustomerFooter } from "@/components/customer-footer"
import { CustomerHeader } from "@/components/customer-header"
import { PortalChromeProvider } from "@/app/portal/portal-chrome-provider"
import { brandAppleIcon, brandIcon, brandName } from "@/lib/brand"
import { loadPortalHeaderName } from "@/lib/portal/account/header"
import { resolvePortalChromeDecision } from "@/lib/portal/chrome-decision"
import "../../../styles/motion.css"
import "./globals.css"
import "./telloya-design.css"

const bodyFont = Inter({ subsets: ["latin"], variable: "--font-body" })
const displayFont = Manrope({ subsets: ["latin"], variable: "--font-display" })

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  applicationName: brandName,
  title: { default: brandName, template: `%s | ${brandName}` },
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
  icons: {
    icon: [{ url: brandIcon, type: "image/png" }],
    apple: [{ url: brandAppleIcon, type: "image/png" }],
  },
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [accountName, decision] = await Promise.all([loadPortalHeaderName(), resolvePortalChromeDecision()])
  const pathname = decision.pathname || (await headers()).get("x-customer-pathname")
  return (
    <html lang="en-GB">
      <body className={`${bodyFont.variable} ${displayFont.variable}`}>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <PortalChromeProvider decision={decision}>
          <CustomerHeader
            accountName={accountName}
            initialPathname={pathname}
            initialProduct={decision.requestedProduct}
            initialEntitled={decision.telloyaEntitled}
          />
          <main id="main-content" className="customer-main" tabIndex={-1}>{children}</main>
          <CustomerFooter
            initialPathname={pathname}
            initialProduct={decision.requestedProduct}
            initialEntitled={decision.telloyaEntitled}
          />
        </PortalChromeProvider>
      </body>
    </html>
  )
}
