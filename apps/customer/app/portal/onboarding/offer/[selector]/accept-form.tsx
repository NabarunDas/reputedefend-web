"use client"

import { useRouter } from "next/navigation"
import { useId, useRef, useState, type FormEvent } from "react"
import {
  cadencePhrase,
  consolidateOfferConsents,
  overageCapExampleMinutes,
  overageRateLabel,
} from "@/lib/portal/onboarding/offer-consent-consolidation"
import type { ReadyOffer } from "@/lib/portal/onboarding/offer-types"
import { telloyaJourneyHref } from "@/lib/portal/product-context"
import { offerIncludesManagedNumber } from "./managed-number-copy"

function acceptedOfferHref(offer: ReadyOffer) {
  const path = `/portal/onboarding/offer/${offer.offerRef}`
  return offer.product === "Telloya" ? telloyaJourneyHref(path) : path
}

function money(minor: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100)
}

type OverageChoice = "no" | "yes"

export function AcceptOfferForm({
  offer,
  onOverageChange,
}: {
  offer: ReadyOffer
  /** Optional live summary sync for the chosen overage state. */
  onOverageChange?: (state: { optedIn: boolean; capMinor: number | null }) => void
}) {
  const router = useRouter()
  const key = useRef(crypto.randomUUID())
  const agreementRef = useRef<HTMLInputElement | null>(null)
  const recurringRef = useRef<HTMLInputElement | null>(null)
  const confirmationRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const consolidatedAuthorityRef = useRef<HTMLInputElement | null>(null)
  const consolidatedRecurringRef = useRef<HTMLInputElement | null>(null)
  const capRef = useRef<HTMLInputElement | null>(null)
  const validationId = useId()
  const overageGroupId = useId()

  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [showConsentErrors, setShowConsentErrors] = useState(false)
  const [agreement, setAgreement] = useState(false)
  const [recurring, setRecurring] = useState(false)
  const [overageChoice, setOverageChoice] = useState<OverageChoice>("no")
  const [cap, setCap] = useState("")
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [consolidatedAuthority, setConsolidatedAuthority] = useState(false)
  const [consolidatedRecurring, setConsolidatedRecurring] = useState(false)

  const consolidation = consolidateOfferConsents(offer)
  const requiredConfirmations = offer.agreement.confirmations
  const period = cadencePhrase(offer.cadence)
  const overage = overageChoice === "yes"
  const managedNumber = offerIncludesManagedNumber(offer)

  function publishOverage(nextChoice: OverageChoice, nextCap: string) {
    if (!onOverageChange) return
    if (nextChoice !== "yes") {
      onOverageChange({ optedIn: false, capMinor: null })
      return
    }
    onOverageChange({ optedIn: true, capMinor: parseCapMinor(nextCap) })
  }

  function parseCapMinor(value: string): number | null {
    if (!/^\d+(\.\d{1,2})?$/.test(value)) return null
    const pounds = Number(value)
    const minor = Math.round(pounds * 100)
    if (!Number.isFinite(pounds) || minor < 1 || minor > 100_000_000) return null
    return minor
  }

  function spendingCapMinor() {
    if (!offer.conditions.overagePermitted || !overage) return null
    return parseCapMinor(cap)
  }

  function buildConfirmations(authority: boolean, connection: boolean, recurringPayment: boolean): Record<string, boolean> {
    if (!consolidation) {
      return Object.fromEntries(requiredConfirmations.map(item => [item.key, checked[item.key] === true]))
    }
    return {
      [consolidation.keys.businessAuthority]: authority,
      [consolidation.keys.connectionKey]: connection,
      [consolidation.keys.recurringPayment]: recurringPayment,
    }
  }

  function consentState() {
    if (consolidation) {
      const agreementAccepted = consolidatedAuthority
      const recurringConsent = consolidatedRecurring
      const confirmations = buildConfirmations(consolidatedAuthority, consolidatedAuthority, consolidatedRecurring)
      const ready = agreementAccepted && recurringConsent
      return { agreementAccepted, recurringConsent, confirmations, ready }
    }
    const agreementAccepted = agreement
    const recurringConsent = offer.recurring ? recurring : false
    const confirmationDone = requiredConfirmations.every(item => checked[item.key] === true)
    const confirmations = buildConfirmations(false, false, false)
    const ready = agreementAccepted && confirmationDone && (!offer.recurring || recurringConsent)
    return { agreementAccepted, recurringConsent, confirmations, ready }
  }

  function focusFirstInvalid(opts: {
    consentReady: boolean
    capMissing: boolean
  }) {
    if (opts.capMissing) {
      capRef.current?.focus()
      return
    }
    if (opts.consentReady) return
    if (consolidation) {
      if (!consolidatedAuthority) {
        consolidatedAuthorityRef.current?.focus()
        return
      }
      if (!consolidatedRecurring) {
        consolidatedRecurringRef.current?.focus()
      }
      return
    }
    if (!agreement) {
      agreementRef.current?.focus()
      return
    }
    for (const item of requiredConfirmations) {
      if (checked[item.key] !== true) {
        confirmationRefs.current[item.key]?.focus()
        return
      }
    }
    if (offer.recurring && !recurring) {
      recurringRef.current?.focus()
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setMessage(null)

    const { agreementAccepted, recurringConsent, confirmations, ready } = consentState()
    const overageCapMinor = spendingCapMinor()
    const capMissing = offer.conditions.overagePermitted && overage && overageCapMinor == null

    if (!ready || capMissing) {
      setShowConsentErrors(true)
      if (capMissing) {
        setMessage("Enter a monthly spending cap to authorise additional usage. No cap is assumed.")
      } else {
        setMessage("Complete the required confirmations before accepting.")
      }
      focusFirstInvalid({ consentReady: ready, capMissing })
      return
    }

    setPending(true)
    try {
      const response = await fetch("/api/portal/onboarding/offer", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": key.current,
        },
        body: JSON.stringify({
          selector: offer.offerRef,
          offerVersion: offer.offerVersion,
          priceMinor: offer.priceMinor,
          taxBehaviour: offer.taxBehaviour,
          taxMinor: offer.taxMinor,
          cadence: offer.cadence,
          agreementRef: offer.agreement.versionRef,
          agreementAccepted,
          recurringConsent,
          confirmations,
          conditions: {
            tier: offer.conditions.tier,
            includedMinutes: offer.conditions.includedMinutes,
            minutesRollover: offer.conditions.minutesRollover,
            baseAmountMinor: offer.conditions.baseAmountMinor,
            guardIncluded: offer.conditions.guardIncluded,
            guardUnitMinor: offer.conditions.guardUnitMinor,
            guardQuantity: offer.conditions.guardQuantity,
            overagePermitted: offer.conditions.overagePermitted,
            overageRateMinor: offer.conditions.overageRateMinor,
            overageOptIn: offer.conditions.overagePermitted ? overage : false,
            overageCapMinor,
          },
        }),
      })
      if (response.ok) {
        router.push(acceptedOfferHref(offer))
        router.refresh()
        return
      }
      const body = await response.json().catch(() => null) as { message?: string } | null
      setMessage(body?.message ?? "We couldn't complete that step. Please try again shortly.")
      setPending(false)
    } catch {
      setMessage("We couldn't complete that step. Please try again shortly.")
      setPending(false)
    }
  }

  const exampleMinutes = offer.conditions.overageRateMinor != null
    ? overageCapExampleMinutes(10, offer.conditions.overageRateMinor)
    : null
  const authorityInvalid = showConsentErrors && consolidation && !consolidatedAuthority
  const recurringInvalid = showConsentErrors && consolidation && !consolidatedRecurring
  const fallbackAgreementInvalid = showConsentErrors && !consolidation && !agreement
  const fallbackRecurringInvalid = showConsentErrors && !consolidation && offer.recurring && !recurring
  const capInvalid = showConsentErrors && overage && spendingCapMinor() == null

  return (
    <form className="offer-accept" onSubmit={submit} noValidate>
      <div className="offer-accept-intro">
        <h2>Accept this offer</h2>
        <p>
          {offer.product === "Telloya"
            ? `This proposal uses ${managedNumber
              ? "a Telloya Managed Business Number"
              : "your existing number with call forwarding"}. `
            : null}
          Acceptance records this offer only. It does not take a payment or start the service.
          Secure payment and setup are separate steps after acceptance.
        </p>
      </div>

      {offer.conditions.overagePermitted && offer.conditions.overageRateMinor != null ? (
        <fieldset className="offer-accept-group offer-accept-optional" aria-labelledby={overageGroupId}>
          <legend id={overageGroupId}>Would you like extra AI receptionist minutes?</legend>
          <p className="offer-overage-lead">
            {offer.conditions.includedMinutes != null
              ? `${offer.conditions.includedMinutes} AI receptionist minutes are included each ${period === "year" ? "year" : "month"}. `
              : null}
            {offer.conditions.minutesRollover
              ? "Unused AI receptionist minutes roll over. "
              : offer.conditions.includedMinutes != null
                ? "Unused AI receptionist minutes do not roll over. "
                : null}
            Extra AI receptionist minutes are {overageRateLabel(offer.conditions.overageRateMinor)} per minute.
            Only charged for additional AI receptionist minutes you actually use, up to a limit you set.
          </p>
          <div className="offer-overage-choices" role="radiogroup" aria-labelledby={overageGroupId}>
            <label className={`offer-overage-choice${overageChoice === "no" ? " is-selected" : ""}`}>
              <input
                type="radio"
                name="overageChoice"
                value="no"
                checked={overageChoice === "no"}
                onChange={() => {
                  setOverageChoice("no")
                  setCap("")
                  publishOverage("no", "")
                }}
              />
              <span>
                <strong>No, thanks</strong>
                <span className="offer-overage-choice-detail">Stay within my included minutes</span>
              </span>
            </label>
            <label className={`offer-overage-choice${overageChoice === "yes" ? " is-selected" : ""}`}>
              <input
                type="radio"
                name="overageChoice"
                value="yes"
                checked={overageChoice === "yes"}
                onChange={() => {
                  setOverageChoice("yes")
                  publishOverage("yes", cap)
                }}
              />
              <span>
                <strong>Yes, allow extra AI receptionist minutes</strong>
                <span className="offer-overage-choice-detail">Pay only for extra AI receptionist minutes used</span>
              </span>
            </label>
          </div>
          {overage ? (
            <div className="offer-cap-field">
              <label htmlFor="offer-overage-cap">Maximum additional monthly spend</label>
              <div className="offer-cap-control">
                <span className="offer-cap-prefix" aria-hidden="true">£</span>
                <input
                  id="offer-overage-cap"
                  ref={capRef}
                  type="text"
                  name="overageCap"
                  inputMode="decimal"
                  autoComplete="off"
                  value={cap}
                  aria-invalid={capInvalid || undefined}
                  aria-describedby="offer-overage-cap-help"
                  onChange={event => {
                    const next = event.target.value
                    setCap(next)
                    publishOverage("yes", next)
                  }}
                />
              </div>
              <p id="offer-overage-cap-help" className="offer-cap-help">
                Enter the most you authorise for extra minutes each month. This is a spending limit, not a purchase
                and not added to the recurring total unless extra minutes are used.
                {exampleMinutes != null
                  ? ` For example, £10 authorises up to ${exampleMinutes} extra minutes at ${overageRateLabel(offer.conditions.overageRateMinor)} per minute.`
                  : null}
              </p>
            </div>
          ) : null}
        </fieldset>
      ) : null}

      <fieldset className="offer-accept-group">
        <legend>Required confirmations</legend>
        {consolidation ? (
          <>
            <label className="offer-check">
              <input
                ref={consolidatedAuthorityRef}
                type="checkbox"
                name="consolidated_authority"
                checked={consolidatedAuthority}
                aria-invalid={authorityInvalid || undefined}
                aria-describedby={authorityInvalid ? validationId : undefined}
                onChange={event => setConsolidatedAuthority(event.target.checked)}
              />
              <span>
                I accept the service agreement, including cancellation terms, and confirm I am authorised to accept it for {consolidation.businessName}.
                {" "}
                <span className="offer-check-secondary">{consolidation.connectionLabel}</span>
              </span>
            </label>
            <label className="offer-check">
              <input
                ref={consolidatedRecurringRef}
                type="checkbox"
                name="consolidated_recurring"
                checked={consolidatedRecurring}
                aria-invalid={recurringInvalid || undefined}
                aria-describedby={recurringInvalid ? validationId : undefined}
                onChange={event => setConsolidatedRecurring(event.target.checked)}
              />
              <span>
                I agree to pay {money(offer.totalMinor)} per {period ?? "period"} on a recurring basis.
              </span>
            </label>
          </>
        ) : (
          <>
            <label className="offer-check">
              <input
                ref={agreementRef}
                type="checkbox"
                name="agreement"
                checked={agreement}
                aria-invalid={fallbackAgreementInvalid || undefined}
                aria-describedby={fallbackAgreementInvalid ? validationId : undefined}
                onChange={event => setAgreement(event.target.checked)}
              />
              <span>I accept the agreement shown above, including the cancellation arrangements.</span>
            </label>
            {requiredConfirmations.map(item => {
              const invalid = showConsentErrors && checked[item.key] !== true
              return (
                <label className="offer-check" key={item.key}>
                  <input
                    ref={element => { confirmationRefs.current[item.key] = element }}
                    type="checkbox"
                    name={item.key}
                    checked={checked[item.key] === true}
                    aria-invalid={invalid || undefined}
                    aria-describedby={invalid ? validationId : undefined}
                    onChange={event => setChecked(current => ({ ...current, [item.key]: event.target.checked }))}
                  />
                  <span>{item.label}</span>
                </label>
              )
            })}
            {offer.recurring ? (
              <label className="offer-check">
                <input
                  ref={recurringRef}
                  type="checkbox"
                  name="recurring"
                  checked={recurring}
                  aria-invalid={fallbackRecurringInvalid || undefined}
                  aria-describedby={fallbackRecurringInvalid ? validationId : undefined}
                  onChange={event => setRecurring(event.target.checked)}
                />
                <span>
                  I agree to the recurring payment for this {offer.cadence === "YEAR" ? "yearly" : "monthly"} arrangement.
                </span>
              </label>
            ) : null}
          </>
        )}
        {showConsentErrors && !consentState().ready ? (
          <p id={validationId} className="offer-accept-validation" role="alert">
            Complete the required confirmations before accepting.
          </p>
        ) : null}
      </fieldset>

      {message && !(showConsentErrors && !consentState().ready && message === "Complete the required confirmations before accepting.") ? (
        <p className="onboarding-banner" role="alert">{message}</p>
      ) : null}
      <button className="portal-button" type="submit" disabled={pending}>
        {pending ? "Recording acceptance" : "Accept offer"}
      </button>
      <p className="offer-accept-footnote">No payment is taken at this step.</p>
    </form>
  )
}
