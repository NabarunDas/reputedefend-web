"use client"

import Image from "next/image"
import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { brandLogoDark, customerHeaderLogoSizes, logoSize, marketingHomeLabel, marketingOrigin } from "@/lib/brand"
import { reloadAuthenticatedDocument } from "@/lib/portal/account/document"
import { PortalAccountMenu } from "@/components/portal-account-menu"

function isTelloyaAppPath(pathname: string | null) {
  return pathname === "/portal/telloya" || !!pathname?.startsWith("/portal/telloya/")
}

export function CustomerHeader({ accountName = null }: { accountName?: string | null }) {
  const pathname = usePathname()
  const portal = pathname === "/portal" || !!pathname?.startsWith("/portal/")
  const telloyaApp = isTelloyaAppPath(pathname)
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    const update = () => setStuck(window.scrollY > 8)
    update()
    window.addEventListener("scroll", update, { passive: true })
    return () => window.removeEventListener("scroll", update)
  }, [])

  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) reloadAuthenticatedDocument()
    }
    window.addEventListener("pageshow", onPageShow)
    return () => window.removeEventListener("pageshow", onPageShow)
  }, [])

  const headerClass = [
    "customer-header",
    stuck ? "is-stuck" : "",
    telloyaApp ? "is-telloya-app" : "",
  ].filter(Boolean).join(" ")

  return (
    <header className={headerClass}>
      <div className="customer-container customer-header-inner">
        {telloyaApp ? (
          <a className="customer-logo-link telloya-app-mark" href="/portal/telloya" aria-label="Telloya home">
            <Image
              src="/brand/telloya-connected-t-lockup.webp"
              alt=""
              width={640}
              height={160}
              sizes="(max-width: 480px) 140px, 168px"
              className="customer-logo telloya-app-lockup"
              priority
            />
          </a>
        ) : (
          <a className="customer-logo-link" href={marketingOrigin} aria-label={marketingHomeLabel}>
            <Image
              src={brandLogoDark}
              alt=""
              width={logoSize.width}
              height={logoSize.height}
              sizes={customerHeaderLogoSizes}
              className="customer-logo"
              priority
            />
          </a>
        )}
        {portal ? (
          <PortalAccountMenu accountName={accountName} />
        ) : (
          <a className="customer-header-return" href={marketingOrigin}>Back to ProfileRelaunch</a>
        )}
      </div>
    </header>
  )
}
