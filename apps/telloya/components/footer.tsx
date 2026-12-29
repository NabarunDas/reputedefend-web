import Link from "next/link"
import { TelloyaLogo } from "@/components/telloya-logo"
import { FooterSocial } from "@/components/footer-social"
import { TelloyaCookieSettingsButton } from "@/components/analytics-consent"
import { readTelloyaGaMeasurementId, telloyaAnalyticsCollectionAllowed } from "@/lib/analytics"
import { brandHomeLabel } from "@/lib/brand"
import { publicLegalDisclosure } from "../../../lib/legal"
import { footerContent } from "@/lib/content"
import { getCustomerPortalHref } from "@/lib/customer-portal"
import { telloyaManagedBusinessNumberEnabled } from "@/lib/managed-business-number"

export function Footer({ deploymentEnvironment }: { deploymentEnvironment?: string }) {
  const currentYear = new Date().getFullYear()
  const disclosure = publicLegalDisclosure()

  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-content">
          <div className="footer-brand">
            <Link href="/" aria-label={brandHomeLabel} className="site-logo-footer">
              <TelloyaLogo variant="symbol" />
            </Link>
            <p className="footer-tagline">{footerContent.tagline}</p>
            <FooterSocial deploymentEnvironment={deploymentEnvironment} />
          </div>

          {footerContent.sections.map((section) => (
            <div key={section.title} className="footer-section">
              <h3 className="footer-section-title">{section.title}</h3>
              {section.links.filter((link) => (
                (link.label !== "Business Number" || telloyaManagedBusinessNumberEnabled())
                && (link.label !== "Customer Login" || getCustomerPortalHref())
              )).map((link) => {
                const href = link.label === "Customer Login" ? getCustomerPortalHref() ?? link.href : link.href
                const isExternal = href.startsWith("http")
                return isExternal ? (
                  <a
                    key={`${section.title}-${link.label}`}
                    href={href}
                    className="footer-link"
                    rel="noopener noreferrer"
                  >
                    {link.label}
                  </a>
                ) : (
                  <Link key={`${section.title}-${link.label}`} href={href} className="footer-link">
                    {link.label}
                  </Link>
                )
              })}
            </div>
          ))}
        </div>

        <div className="footer-bottom">
          <div>
            <ul className="footer-legal">
              {footerContent.legal.map((item) => {
                const isExternal = item.href.startsWith("http")
                return (
                  <li key={item.href}>
                    {isExternal ? (
                      <a
                        href={item.href}
                        className="footer-legal-link"
                        rel="noopener noreferrer"
                      >
                        {item.label}
                      </a>
                    ) : (
                      <Link href={item.href} className="footer-legal-link">
                        {item.label}
                      </Link>
                    )}
                  </li>
                )
              })}
              {telloyaAnalyticsCollectionAllowed(deploymentEnvironment) && readTelloyaGaMeasurementId() ? (
                <li>
                  <TelloyaCookieSettingsButton
                    deploymentEnvironment={deploymentEnvironment}
                  />
                </li>
              ) : null}
            </ul>
            <p className="footer-note">{footerContent.note}</p>
          </div>
          <div className="text-sm opacity-70">
            <p className="mb-2">{disclosure.tradingStatement}</p>
            <p className="mb-2">
              © {currentYear} {disclosure.operator}. {disclosure.companyNumber} {disclosure.placeOfRegistration}
            </p>
            <p>
              {disclosure.registeredOfficeLabel}: {disclosure.registeredOfficeInline}
            </p>
          </div>
        </div>
      </div>
    </footer>
  )
}
