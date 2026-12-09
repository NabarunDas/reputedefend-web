"use client"

import Image from "next/image"
import { useEffect, useState } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { isSharedPortalPath, parseProductContext } from "@/lib/portal/product-context"
import { brandLogoDark, customerHeaderLogoSizes, logoSize, marketingHomeLabel, marketingOrigin } from "@/lib/brand"
import { reloadAuthenticatedDocument } from "@/lib/portal/account/document"
import { PortalAccountMenu } from "@/components/portal-account-menu"
import { ProductSwitch } from "@/app/portal/product-switch"

function isTelloyaJourneyPath(pathname: string | null) {
  return pathname === "/portal/onboarding"
    || pathname === "/portal/onboarding/visual"
    || !!pathname?.startsWith("/portal/onboarding/offer/")
}

function isTelloyaAppPath(pathname: string | null) {
  return pathname === "/portal/telloya"
    || !!pathname?.startsWith("/portal/telloya/")
    || pathname === "/portal/onboarding/setup"
    || !!pathname?.startsWith("/portal/onboarding/setup/")
    || isTelloyaJourneyPath(pathname)
}

function isTelloyaVisualPath(pathname: string | null) {
  return pathname === "/portal/telloya/visual" || !!pathname?.startsWith("/portal/telloya/visual/")
}

function isLoginGatewayPath(pathname: string | null) {
  return pathname === "/login" || !!pathname?.startsWith("/login/")
}

export function CustomerHeader({
  accountName = null,
  initialPathname = null,
}: {
  accountName?: string | null
  initialPathname?: string | null
}) {
  const pathname = usePathname() ?? initialPathname
  const search = useSearchParams()
  const portal = pathname === "/portal" || !!pathname?.startsWith("/portal/")
  const telloyaShared = !!pathname && isSharedPortalPath(pathname) && parseProductContext(search.get("product")) === "telloya"
  const telloyaApp = isTelloyaAppPath(pathname) || telloyaShared
  const telloyaVisual = isTelloyaVisualPath(pathname)
  const loginGateway = isLoginGatewayPath(pathname)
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

  if (loginGateway) return null

  const headerClass = [
    "customer-header",
    stuck ? "is-stuck" : "",
    telloyaApp ? "is-telloya-app" : "",
  ].filter(Boolean).join(" ")

  return (
    <header className={headerClass}>
      <div className="customer-container customer-header-inner">
        {telloyaApp ? (
          <a className="customer-logo-link telloya-app-mark ty-brand" href="/portal/telloya" aria-label="Telloya home">
            <Image
              src="/brand/telloya-connected-t-lockup.webp"
              alt=""
              width={640}
              height={160}
              sizes="168px"
              className="customer-logo telloya-app-lockup"
              priority
            />
            <small>by ProfileRelaunch</small>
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
          <div className={telloyaApp ? "telloya-header-actions" : undefined}>
            {telloyaApp ? <ProductSwitch initial={telloyaVisual ? [] : undefined} /> : null}
            <PortalAccountMenu accountName={accountName} />
          </div>
        ) : (
          <a className="customer-header-return" href={marketingOrigin}>Back to ProfileRelaunch</a>
        )}
      </div>
    </header>
  )
}
