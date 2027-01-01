"use client"

import { useState } from "react"
import type { TelloyaEnquiryDetail, TelloyaEnquiryReviewStatus } from "@/lib/portal/telloya/types"
import { PortalLink } from "@/components/portal-link"
import { telloyaCallbackHref } from "@/lib/portal/telloya/callback"
import { EnquiryReviewForm } from "./enquiry-review-form"

function when(value: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Europe/London",
    }).format(new Date(value))
  } catch {
    return value
  }
}

function capturedText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function locationQuery(selected: string | null) {
  if (!selected || !/^tl-[0-9a-f]{64}$/.test(selected)) return ""
  return `?location=${encodeURIComponent(selected)}`
}

function followUpStatusLabel(status: string | null | undefined): string {
  if (status === "resolved") return "Resolved"
  if (status === "reviewed") return "Reviewed"
  if (status === "new") return "Not reviewed"
  return "Not recorded"
}

function followUpStatusTone(status: string | null | undefined): "ready" | "neutral" | "new" {
  if (status === "resolved") return "ready"
  if (status === "reviewed") return "neutral"
  return "new"
}

function EnquiryStatusPills({ item }: { item: { incomplete?: boolean; reviewStatus?: string | null } }) {
  return (
    <>
      {item.incomplete === true ? <span className="telloya-status-pill" data-tone="warn">Capture incomplete</span> : null}
      <span className="telloya-status-pill" data-tone={followUpStatusTone(item.reviewStatus)}>
        {followUpStatusLabel(item.reviewStatus)}
      </span>
    </>
  )
}

function isReviewStatus(value: string | null | undefined): value is TelloyaEnquiryReviewStatus {
  return value === "new" || value === "reviewed" || value === "resolved"
}

function enquiryProjectionKey(enquiry: TelloyaEnquiryDetail) {
  return `${enquiry.selector}:${enquiry.reviewStatus ?? ""}:${enquiry.reviewNote ?? ""}`
}

export function TelloyaEnquiryDetailView({
  enquiry,
  locationSelected = null,
}: {
  enquiry: TelloyaEnquiryDetail
  locationSelected?: string | null
}) {
  const projectionKey = enquiryProjectionKey(enquiry)
  const [followUp, setFollowUp] = useState({
    projectionKey,
    selector: enquiry.selector,
    status: enquiry.reviewStatus,
    note: enquiry.reviewNote,
  })
  if (enquiry.selector !== followUp.selector || projectionKey !== followUp.projectionKey) {
    setFollowUp({
      projectionKey,
      selector: enquiry.selector,
      status: enquiry.reviewStatus,
      note: enquiry.reviewNote,
    })
  }
  const callbackHref = telloyaCallbackHref(enquiry.callbackNumber)
  const live = { ...enquiry, reviewStatus: followUp.status, reviewNote: followUp.note }

  return (
    <div className="telloya-page">
      <p className="telloya-breadcrumb">
        <PortalLink href={`/portal/telloya/enquiries${locationQuery(locationSelected ?? null)}`}>All enquiries</PortalLink>
        <span aria-hidden="true"> / </span>
        <span>{enquiry.callerName ?? "Enquiry"}</span>
      </p>
      <header className="telloya-page-head">
        <div className="telloya-page-head-copy">
          <h1>{enquiry.serviceRequested ?? enquiry.callerName ?? "Enquiry"}</h1>
          <p className="lead">
            {enquiry.callerName ?? "Caller"} · {when(enquiry.createdAt)} · {enquiry.locationName}
            {" · "}
            <EnquiryStatusPills item={live} />
          </p>
        </div>
      </header>

      <div className="telloya-detail-split">
        <section className="telloya-panel-card telloya-request-card" aria-labelledby="telloya-request-heading">
          <h2 id="telloya-request-heading">Caller request</h2>
          <dl className="telloya-facts">
            {capturedText(enquiry.serviceRequested) ? <div><dt>Service requested</dt><dd>{enquiry.serviceRequested}</dd></div> : null}
            {capturedText(enquiry.jobLocation) ? <div><dt>Job location</dt><dd>{enquiry.jobLocation}</dd></div> : null}
            {enquiry.followUpRequested === true
              ? <div><dt>Caller asked for follow-up</dt><dd>Requested</dd></div>
              : enquiry.followUpRequested === false
                ? <div><dt>Caller asked for follow-up</dt><dd>Follow-up not requested</dd></div>
                : null}
            <div>
              <dt>AI capture</dt>
              <dd>
                {enquiry.analysisPending
                  ? "Awaiting analysis"
                  : enquiry.captureComplete === false || enquiry.incomplete
                    ? "Incomplete"
                    : enquiry.enquiryKind === "information"
                      ? "Information call"
                      : enquiry.enquiryKind === "failed"
                        ? "Failed call"
                        : "Captured"}
              </dd>
            </div>
            <div>
              <dt>Your follow-up</dt>
              <dd>{followUpStatusLabel(live.reviewStatus)}</dd>
            </div>
          </dl>
        </section>

        <section className="telloya-panel-card telloya-contact-card" aria-labelledby="telloya-contact-heading">
          <h2 id="telloya-contact-heading">Callback details</h2>
          <dl className="telloya-facts">
            {capturedText(enquiry.callerName) ? <div><dt>Caller</dt><dd>{enquiry.callerName}</dd></div> : null}
            {capturedText(enquiry.callbackNumber) ? <div><dt>Callback number</dt><dd>{enquiry.callbackNumber}</dd></div> : null}
            {capturedText(enquiry.callbackWindow) ? <div><dt>Preferred callback time</dt><dd>{enquiry.callbackWindow}</dd></div> : null}
            {!capturedText(enquiry.callerName) && !capturedText(enquiry.callbackNumber) && !capturedText(enquiry.callbackWindow)
              ? <div><dt>Contact</dt><dd>No caller contact details were recorded.</dd></div>
              : null}
          </dl>
          {callbackHref ? (
            <p className="portal-actions">
              <PortalLink className="portal-button" href={callbackHref}>Call back</PortalLink>
            </p>
          ) : null}
        </section>
      </div>

      <section className="telloya-panel-card telloya-summary-card" aria-labelledby="telloya-summary-heading">
        <h2 id="telloya-summary-heading">Summary</h2>
        <p className="telloya-summary-text">{enquiry.summary ?? enquiry.summaryPreview ?? "No summary available."}</p>
      </section>
      {enquiry.capturedAnswers.length > 0 ? (
        <section className="telloya-panel-card" aria-labelledby="telloya-answers-heading">
          <h2 id="telloya-answers-heading">Additional captured answers</h2>
          <dl className="telloya-facts">
            {enquiry.capturedAnswers.map(answer => (
              <div key={answer.key}><dt>{answer.label}</dt><dd>{answer.value}</dd></div>
            ))}
          </dl>
        </section>
      ) : null}
      {live.reviewStatus ? (
        <EnquiryReviewForm
          key={`${enquiry.selector}:${projectionKey}`}
          selector={enquiry.selector}
          projectionKey={projectionKey}
          status={live.reviewStatus}
          note={live.reviewNote}
          onFollowUpChange={(savedSelector, savedKey, nextStatus, nextNote) => {
            if (!isReviewStatus(nextStatus)) return
            setFollowUp(current =>
              current.selector !== savedSelector || current.projectionKey !== savedKey
                ? current
                : { ...current, status: nextStatus, note: nextNote },
            )
          }}
        />
      ) : (
        <section className="telloya-panel-card" aria-labelledby="telloya-review-heading">
          <h2 id="telloya-review-heading">Your follow-up</h2>
          <p>Follow-up status is not available for this enquiry yet.</p>
        </section>
      )}
    </div>
  )
}
