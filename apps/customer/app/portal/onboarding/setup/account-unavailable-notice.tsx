"use client"

import { useState } from "react"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"
import {
  ACCOUNT_UNAVAILABLE_PAGE_COPY,
  ACCOUNT_UNAVAILABLE_PAGE_TITLE,
} from "@/lib/portal/onboarding/account-unavailable"

export function AccountUnavailableNotice({
  title = ACCOUNT_UNAVAILABLE_PAGE_TITLE,
}: {
  title?: string
}) {
  const [visible, setVisible] = useState(true)
  return (
    <div className="setup-centre">
      <header className="ty-pagehead">
        <h1>{title}</h1>
      </header>
      {visible ? (
        <p className="portal-banner portal-banner-pending" role="status">
          {ACCOUNT_UNAVAILABLE_PAGE_COPY}
          {" "}
          <button type="button" className="portal-button secondary" onClick={() => setVisible(false)}>
            Dismiss
          </button>
        </p>
      ) : null}
      <p className="portal-support-links">
        {telloyaContactHref ? (
          <a className="portal-button secondary" href={telloyaContactHref}>Contact Telloya support</a>
        ) : null}
        <a className="portal-button secondary" href="/portal/onboarding/setup">Return to your setup</a>
      </p>
    </div>
  )
}
