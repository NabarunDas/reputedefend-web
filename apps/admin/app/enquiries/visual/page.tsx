import { notFound } from "next/navigation"
import { TelloyaIssuedOfferSummary, TelloyaOfferActions, type TelloyaReadyOffer } from "../telloya-offer-actions"
import { PageHeader } from "../../ui"

/**
 * Local visual QA surface for issued Telloya offers and replacement actions.
 * Available only while Next is running in development. Not linked from the app.
 */
export const metadata = { title: "Telloya issued offer visual" }

const growthId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const locationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const amendmentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

const willowbrook: TelloyaReadyOffer = {
  availability: "ready",
  subscriptionId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  offerRef: "VC-26-WILLOW",
  state: "OFFERED",
  version: 2,
  amendments: [],
  planVersionId: growthId,
  amountMinor: 8899,
  tier: "GROWTH",
  includedMinutes: 300,
  managedBusinessNumberIncluded: true,
  managedBusinessNumberAmountMinor: 999,
  managedRoutingMinutes: 1000,
  connectionMethod: "managed_business_number",
  guardQuantity: 0,
  agreementVersionRef: "TELLOYA-REVIEW-2026-12-20-C",
  enquiryRef: "TY-26-WILLOW",
  emailQueued: true,
  emailLifecycle: "QUEUED",
  emailDeliveryStatus: "PROVIDER_ACCEPTED",
  emailRecipient: "alex@willowbrook.test",
  plans: [
    { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", tier: "BASIC", label: "Basic", amountMinor: 4900, includedMinutes: 120, locationCap: 1 },
    { id: growthId, tier: "GROWTH", label: "Growth", amountMinor: 7900, includedMinutes: 300, locationCap: 1 },
  ],
  locations: [{ id: locationId, name: "Willowbrook salon", selected: false, operating: true }],
}

const existingNumber: TelloyaReadyOffer = {
  ...willowbrook,
  offerRef: "VC-26-EXIST",
  amountMinor: 7900,
  managedBusinessNumberIncluded: false,
  managedBusinessNumberAmountMinor: 0,
  managedRoutingMinutes: 0,
  connectionMethod: "existing_number",
  emailDeliveryStatus: "NONE",
  emailLifecycle: "QUEUED",
}

type State = "issued" | "revision" | "existing"

export default async function TelloyaIssuedOfferVisualPage({
  searchParams,
}: {
  searchParams?: Promise<{ state?: string }>
}) {
  if (process.env.NODE_ENV === "production") notFound()
  const params = searchParams ? await searchParams : {}
  const state: State = params.state === "revision" || params.state === "existing" ? params.state : "issued"
  const offer = state === "existing"
    ? existingNumber
    : state === "revision"
      ? {
        ...willowbrook,
        amendments: [{
          id: amendmentId,
          status: "REQUESTED",
          version: 1,
          text: "Please keep Managed Business Number and add Guard for the annex.",
        }],
      }
      : willowbrook
  return (
    <section className="page">
      <PageHeader
        title={state === "revision" ? "Issued offer with change request" : state === "existing" ? "Issued existing-number offer" : "Issued Willowbrook offer"}
        description="Local visual of the read-only issued offer summary and replacement workflow. Not a live enquiry."
      />
      <TelloyaIssuedOfferSummary offer={offer} />
      <TelloyaOfferActions offer={offer} />
    </section>
  )
}
