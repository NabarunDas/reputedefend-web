import Image from "next/image"
import type { AcceptedOffer, CommercialOfferRead, ReadyOffer } from "@/lib/portal/onboarding/offer-types"

type ShownOffer = ReadyOffer | AcceptedOffer
type LimitedOffer = ShownOffer | Extract<
  CommercialOfferRead,
  { status: "terms_pending" | "conditions_pending" | "withdrawn" | "expired" | "changed" | "superseded" }
>

function BuildingIcon() {
  return (
    <svg className="offer-profile-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 20V8l8-4 8 4v12M9 20v-5h6v5M9 10h.01M15 10h.01M9 13h.01M15 13h.01"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function MapPinIcon() {
  return (
    <svg className="offer-profile-icon offer-profile-icon-sm" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="11" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  )
}

function GuardMark() {
  return (
    <svg className="offer-service-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3.5l6.5 2.8v5.4c0 4.2-2.7 6.6-6.5 8.8-3.8-2.2-6.5-4.6-6.5-8.8V6.3L12 3.5z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}

function TelloyaMark() {
  return (
    <Image
      className="offer-service-mark offer-service-mark-telloya"
      src="/brand/telloya-connected-t-icon.webp"
      alt=""
      width={48}
      height={48}
      sizes="28px"
    />
  )
}

function locationCountLabel(count: number): string {
  return count === 1 ? "1 location" : `${count} locations`
}

export function BusinessProfileCard({ offer }: { offer: LimitedOffer }) {
  const locations = "locations" in offer && offer.locations ? offer.locations : []
  const guardLocations = "guardLocations" in offer ? offer.guardLocations : []
  return (
    <section className="offer-panel offer-profile-card" aria-labelledby="offer-business">
      <div className="offer-profile-head">
        <span className="offer-profile-mark" aria-hidden="true"><BuildingIcon /></span>
        <div className="offer-profile-copy">
          <p className="offer-profile-kicker">Prepared for</p>
          <h2 id="offer-business" className="offer-business-name">{offer.businessName}</h2>
        </div>
      </div>
      {locations.length > 0 ? (
        <div className="offer-profile-locations">
          <p className="offer-profile-locations-meta">
            <MapPinIcon />
            <span>
              {offer.product === "Telloya" ? "Telloya" : "Service"} · {locationCountLabel(locations.length)}
            </span>
          </p>
          <ul>
            {locations.map(location => <li key={location}>{location}</li>)}
          </ul>
        </div>
      ) : null}
      {guardLocations.length > 0 ? (
        <div className="offer-profile-locations offer-profile-locations-guard">
          <p className="offer-profile-locations-meta">
            <MapPinIcon />
            <span>Relaunch Guard · {locationCountLabel(guardLocations.length)}</span>
          </p>
          <ul>
            {guardLocations.map(location => (
              <li key={location.locationId}>{location.locationName}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

type ServiceItem = {
  key: string
  name: string
  detail: string | null
  mark: "telloya" | "guard" | "plain"
}

function serviceItems(offer: ShownOffer): ServiceItem[] {
  const items: ServiceItem[] = []
  for (const service of offer.services) {
    if (service === "Telloya") {
      items.push({
        key: "Telloya",
        name: "Telloya",
        detail: offer.conditions.tier ? `${offer.conditions.tier} plan` : null,
        mark: "telloya",
      })
      continue
    }
    if (service === "Complete") {
      items.push({
        key: "Complete",
        name: "Complete",
        detail: offer.conditions.tier ? `${offer.conditions.tier} plan` : null,
        mark: "telloya",
      })
      continue
    }
    if (service === "Relaunch Guard") {
      const guardDetail = offer.conditions.guardIncluded && offer.conditions.guardQuantity > 0
        ? locationCountLabel(offer.conditions.guardQuantity)
        : null
      items.push({
        key: "Relaunch Guard",
        name: "Relaunch Guard",
        detail: guardDetail,
        mark: "guard",
      })
      continue
    }
    if (service === "Managed Business Number") {
      const routing = offer.conditions.managedRoutingMinutes
      items.push({
        key: "Managed Business Number",
        name: "Managed Business Number",
        detail: routing
          ? `${routing.toLocaleString("en-GB")} mobile routing minutes each month`
          : "Dedicated UK business number",
        mark: "plain",
      })
      continue
    }
    items.push({ key: service, name: service, detail: null, mark: "plain" })
  }
  if (
    offer.conditions.managedBusinessNumberIncluded
    && !items.some(item => item.key === "Managed Business Number")
  ) {
    const routing = offer.conditions.managedRoutingMinutes
    items.push({
      key: "Managed Business Number",
      name: "Managed Business Number",
      detail: routing
        ? `${routing.toLocaleString("en-GB")} mobile routing minutes each month`
        : "Dedicated UK business number",
      mark: "plain",
    })
  }
  return items
}

export function IncludedServicesCard({ offer }: { offer: ShownOffer }) {
  const items = serviceItems(offer)
  const managed = offer.conditions.managedBusinessNumberIncluded === true
    || offer.services.includes("Managed Business Number")
  return (
    <section className="offer-panel offer-services-card" aria-labelledby="offer-services">
      <h2 id="offer-services">Included services</h2>
      <ul className="offer-service-items">
        {items.map(item => (
          <li key={item.key} className="offer-service-item">
            <span className="offer-service-mark-wrap" aria-hidden="true">
              {item.mark === "telloya" ? <TelloyaMark /> : null}
              {item.mark === "guard" ? <GuardMark /> : null}
              {item.mark === "plain" ? <span className="offer-service-mark-fallback" /> : null}
            </span>
            <span className="offer-service-copy">
              <span className="offer-service-name">{item.name}</span>
              {item.detail ? <span className="offer-service-detail">{item.detail}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {managed ? (
        <p className="offer-service-note">
          AI receptionist minutes and mobile routing minutes are separate allowances.
          Calls ring your existing mobile first while mobile routing minutes remain.
          Once that allowance is exhausted, calls route directly to the AI receptionist.
        </p>
      ) : null}
    </section>
  )
}
