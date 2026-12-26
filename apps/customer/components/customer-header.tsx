"use client"

import Image from "next/image"
import { useEffect, useState } from "react"
import type { PortalProductContext } from "@/lib/portal/product-context"
import { brandLogoDark, customerHeaderLogoSizes, logoSize, marketingHomeLabel, marketingOrigin } from "@/lib/brand"
import { reloadAuthenticatedDocument } from "@/lib/portal/account/document"
import { PortalAccountMenu } from "@/components/portal-account-menu"
import { PortalLink } from "@/components/portal-link"
import { useTelloyaWorkspaceChrome } from "@/app/portal/portal-chrome-provider"
import { ProductSwitch } from "@/app/portal/product-switch"
import type { ProductSwitchChoice } from "@/lib/portal/products/switch"

function isTelloyaVisualPath(pathname: string | null) {
  return pathname === "/portal/telloya/visual" || !!pathname?.startsWith("/portal/telloya/visual/")
}

function visualProductSwitchChoices(pathname: string | null): ProductSwitchChoice[] | undefined {
  if (isTelloyaVisualPath(pathname)) return []
  if (pathname === "/portal/recovery/visual" || pathname === "/portal/payments/visual" || pathname === "/portal/permissions/visual" || pathname === "/portal/cases/visual") {
    return [
      { key: "recovery", name: "Recovery & Review Support", kind: "open", href: "/portal/recovery", note: null },
      { key: "telloya", name: "Telloya", kind: "open", href: "/portal/telloya", note: null },
    ]
  }
  return undefined
}

function isLoginGatewayPath(pathname: string | null) {
  return pathname === "/login" || !!pathname?.startsWith("/login/")
}

export function CustomerHeader({
  accountName = null,
  initialPathname = null,
  initialProduct = null,
  initialEntitled = false,
}: {
  accountName?: string | null
  initialPathname?: string | null
  initialProduct?: PortalProductContext | null
  initialEntitled?: boolean
}) {
  const chrome = useTelloyaWorkspaceChrome({ pathname: initialPathname, product: initialProduct, entitled: initialEntitled })
  const pathname = chrome.pathname
  const portal = pathname === "/portal" || !!pathname?.startsWith("/portal/")
  const telloyaApp = chrome.telloya
  const recoveryApp = chrome.recovery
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
    recoveryApp ? "is-recovery-app" : "",
  ].filter(Boolean).join(" ")

  return (
    <header className={headerClass}>
      <div className="customer-container customer-header-inner">
        {telloyaApp ? (
          <PortalLink className="customer-logo-link telloya-app-mark ty-brand" href="/portal/telloya" aria-label="Telloya home">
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
          </PortalLink>
        ) : recoveryApp ? (
          <PortalLink className="customer-logo-link telloya-app-mark ty-brand" href="/portal/recovery" aria-label="ProfileRelaunch home">
            <Image
              src="/brand/profile-relaunch-logo-light.png"
              alt=""
              width={logoSize.width}
              height={logoSize.height}
              sizes="168px"
              className="customer-logo recovery-app-lockup"
              priority
            />
          </PortalLink>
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
          <div className={telloyaApp || recoveryApp ? "telloya-header-actions" : undefined}>
            {telloyaApp || recoveryApp ? <ProductSwitch initial={visualProductSwitchChoices(pathname)} /> : null}
            <PortalAccountMenu accountName={accountName} />
          </div>
        ) : (
          <a className="customer-header-return" href={marketingOrigin}>Back to ProfileRelaunch</a>
        )}
      </div>
    </header>
  )
}
