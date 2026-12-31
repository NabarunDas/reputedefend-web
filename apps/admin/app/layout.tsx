import type { Metadata } from "next"
import { isProductionAdminEnvironment } from "@/lib/auth/config"
import { AdminShell } from "./admin-shell"
import "../../../styles/motion.css"
import "./globals.css"

export const dynamic = "force-dynamic"
export const metadata: Metadata = {
  title: { default: "Admin Portal", template: "%s | ProfileRelaunch Admin" },
  robots: { index: false, follow: false, noarchive: true },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-GB"><body>
    <a className="skip-link" href="#main-content">Skip to content</a>
    <AdminShell environment={isProductionAdminEnvironment() ? null : "DEV"}>{children}</AdminShell>
  </body></html>
}
