"use client"

import { useRouter } from "next/navigation"
import { useRef, useState, type FormEvent } from "react"
import type { ReadyOffer } from "@/lib/portal/onboarding/offer-types"

function money(minor: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100)
}

export function AcceptOfferForm({ offer }: { offer: ReadyOffer }) {
  const router = useRouter()
  const key = useRef(crypto.randomUUID())
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [agreement, setAgreement] = useState(false)
  const [recurring, setRecurring] = useState(false)
  const [overage, setOverage] = useState(false)
  const [cap, setCap] = useState("")
  const [checked, setChecked] = useState<Record<string, boolean>>({})

  const requiredConfirmations = offer.agreement.confirmations
  const confirmationDone = requiredConfirmations.every(item => checked[item.key] === true)
  const consentReady = agreement
    && confirmationDone
    && (!offer.recurring || recurring)
  const missing: string[] = []
  if (!agreement) missing.push("Accept the agreement")
  for (const item of requiredConfirmations) {
    if (checked[item.key] !== true) missing.push(item.label)
  }
  if (offer.recurring && !recurring) missing.push("Agree to the recurring payment")

  function spendingCapMinor() {
    if (!offer.conditions.overagePermitted || !overage) return null
    if (!/^\d+(\.\d{1,2})?$/.test(cap)) return null
    const pounds = Number(cap)
    const minor = Math.round(pounds * 100)
    if (!Number.isFinite(pounds) || minor < 1 || minor > 100_000_000) return null
    return minor
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setMessage(null)
    const overageCapMinor = spendingCapMinor()
    if (offer.conditions.overagePermitted && overage && overageCapMinor == null) {
      setMessage("Enter a monthly spending cap to authorise additional usage. No cap is assumed.")
      setPending(false)
      return
    }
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
          agreementAccepted: agreement,
          recurringConsent: offer.recurring ? recurring : false,
          confirmations: Object.fromEntries(offer.agreement.confirmations.map(item => [item.key, checked[item.key] === true])),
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
        router.push(`/portal/onboarding/offer/${offer.offerRef}`)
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

  return (
    <form className="offer-accept" onSubmit={submit} noValidate>
      <div className="offer-accept-intro">
        <h2>Accept this offer</h2>
        <p>
          Acceptance records this offer only. It does not take a payment or start the service.
          Secure payment and setup are separate steps after acceptance.
        </p>
      </div>

      <fieldset className="offer-accept-group">
        <legend>Required confirmations</legend>
        <label className="offer-check">
          <input
            type="checkbox"
            name="agreement"
            checked={agreement}
            onChange={event => setAgreement(event.target.checked)}
          />
          <span>I accept the agreement shown above, including the cancellation arrangements.</span>
        </label>
        {requiredConfirmations.map(item => (
          <label className="offer-check" key={item.key}>
            <input
              type="checkbox"
              name={item.key}
              checked={checked[item.key] === true}
              onChange={event => setChecked(current => ({ ...current, [item.key]: event.target.checked }))}
            />
            <span>{item.label}</span>
          </label>
        ))}
        {offer.recurring ? (
          <label className="offer-check">
            <input
              type="checkbox"
              name="recurring"
              checked={recurring}
              onChange={event => setRecurring(event.target.checked)}
            />
            <span>
              I agree to the recurring payment for this {offer.cadence === "YEAR" ? "yearly" : "monthly"} arrangement.
            </span>
          </label>
        ) : null}
        {!consentReady && missing.length > 0 ? (
          <p className="offer-accept-progress" role="status">
            Still needed: {missing.map(item => item.replace(/\.$/, "")).join("; ")}.
          </p>
        ) : (
          <p className="offer-accept-progress is-ready" role="status">Required confirmations are complete.</p>
        )}
      </fieldset>

      {offer.conditions.overagePermitted && offer.conditions.overageRateMinor != null ? (
        <fieldset className="offer-accept-group offer-accept-optional">
          <legend>Optional additional usage</legend>
          <p>
            Additional usage is separate from the recurring charge. Leave this off unless you want to
            authorise extra minutes up to a monthly spending cap. The cap is not a committed charge.
          </p>
          <label className="offer-check">
            <input
              type="checkbox"
              name="overage"
              checked={overage}
              onChange={event => {
                setOverage(event.target.checked)
                if (!event.target.checked) setCap("")
              }}
            />
            <span>
              I agree to additional usage at {money(offer.conditions.overageRateMinor)} per minute.
              This is separate from the recurring charge.
            </span>
          </label>
          {overage ? (
            <div className="offer-cap-field">
              <label htmlFor="offer-overage-cap">Monthly spending cap</label>
              <div className="offer-cap-control">
                <span className="offer-cap-prefix" aria-hidden="true">£</span>
                <input
                  id="offer-overage-cap"
                  type="text"
                  name="overageCap"
                  inputMode="decimal"
                  autoComplete="off"
                  value={cap}
                  aria-describedby="offer-overage-cap-help"
                  onChange={event => setCap(event.target.value)}
                />
              </div>
              <p id="offer-overage-cap-help" className="offer-cap-help">
                Enter the maximum extra amount each month in pounds. Example: 25.00. This cap is not
                added to the recurring total unless additional usage is used.
              </p>
            </div>
          ) : null}
        </fieldset>
      ) : null}

      {message ? <p className="onboarding-banner" role="alert">{message}</p> : null}
      <button className="portal-button" type="submit" disabled={pending}>
        {pending ? "Recording acceptance" : "Accept offer"}
      </button>
    </form>
  )
}
