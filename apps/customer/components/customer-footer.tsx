"use client"

import Image from "next/image"
import { usePathname } from "next/navigation"
import { brandLogoLight, brandName, brandTagline, logoSize, marketingHomeLabel, marketingOrigin } from "@/lib/brand"

const links = [
  { label: marketingHomeLabel, href: `${marketingOrigin}/` },
  { label: "Contact", href: `${marketingOrigin}/contact` },
  { label: "Privacy", href: `${marketingOrigin}/privacy` },
  { label: "Terms", href: `${marketingOrigin}/terms` },
] as const

const compactLinks = [
  { label: "Privacy", href: `${marketingOrigin}/privacy` },
  { label: "Terms", href: `${marketingOrigin}/terms` },
] as const

function isTelloyaWorkspacePath(pathname: string | null) {
  return pathname === "/portal/telloya" || !!pathname?.startsWith("/portal/telloya/")
}

export function CustomerFooter() {
  const pathname = usePathname()
  const compact = isTelloyaWorkspacePath(pathname)
  const year = new Date().getFullYear()

  if (compact) {
    return (
      <footer className="customer-footer is-portal-compact">
        <div className="customer-container customer-footer-inner">
          <nav className="customer-footer-nav" aria-label="Legal">
            <ul>
              {compactLinks.map(link => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="customer-footer-meta">
            <p>© {year} {brandName}.</p>
            <p>{brandName} is independent of Google.</p>
          </div>
        </div>
      </footer>
    )
  }

  return (
    <footer className="customer-footer">
      <div className="customer-container customer-footer-inner">
        <Image
          src={brandLogoLight}
          alt={brandName}
          width={logoSize.width}
          height={logoSize.height}
          sizes="180px"
          className="customer-logo customer-logo-footer"
        />
        <p className="customer-footer-tagline">{brandTagline}</p>
        <nav className="customer-footer-nav" aria-label="ProfileRelaunch">
          <ul>
            {links.map(link => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="customer-footer-meta">
          <p>© {year} {brandName}.</p>
          <p>{brandName} is independent of Google.</p>
        </div>
      </div>
    </footer>
  )
}
