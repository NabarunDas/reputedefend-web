"use client"

import Image from "next/image"
import { brandLogoLight, brandName, brandTagline, logoSize, marketingHomeLabel, marketingOrigin } from "@/lib/brand"
import type { PortalProductContext } from "@/lib/portal/product-context"
import { useTelloyaWorkspaceChrome } from "@/app/portal/portal-chrome-provider"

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

function isLoginGatewayPath(pathname: string | null) {
  return pathname === "/login" || !!pathname?.startsWith("/login/")
}

export function CustomerFooter({
  initialPathname = null,
  initialProduct = null,
  initialEntitled = false,
}: {
  initialPathname?: string | null
  initialProduct?: PortalProductContext | null
  initialEntitled?: boolean
} = {}) {
  const chrome = useTelloyaWorkspaceChrome({ pathname: initialPathname, product: initialProduct, entitled: initialEntitled })
  const pathname = chrome.pathname
  const loginGateway = isLoginGatewayPath(pathname)
  const compact = loginGateway || chrome.telloya || chrome.recovery
  const year = new Date().getFullYear()

  if (loginGateway) {
    return (
      <footer className="customer-footer is-login-compact">
        <div className="customer-container customer-footer-inner">
          <p className="customer-footer-copy">© {year} {brandName}</p>
          <nav className="customer-footer-nav" aria-label="Legal">
            <ul>
              {compactLinks.map(link => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </footer>
    )
  }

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
              <li><span className="customer-footer-copy">© {year} {brandName}. Independent of Google.</span></li>
            </ul>
          </nav>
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
