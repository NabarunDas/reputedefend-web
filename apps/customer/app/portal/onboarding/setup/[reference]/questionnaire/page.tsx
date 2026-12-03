import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { loadSetupQuestionnaire } from "@/lib/portal/onboarding/questionnaire-load"
import {
  emptyQuestionnaireAnswers,
  suggestedGreeting,
} from "@/lib/portal/onboarding/questionnaire-types"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { getPortalSession } from "@/lib/portal/session"
import { StateBanner, SupportLinks } from "@/components/portal-ui"
import { QuestionnaireForm } from "./questionnaire-form"

export const metadata = { title: "Personalise your receptionist" }

export default async function SetupQuestionnairePage({
  params,
}: {
  params: Promise<{ reference: string }>
}) {
  if (!portalAvailable()) redirect("/")
  if (!productsHubEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal")
  }
  if (!commercialSetupHandoverReadEnabled()) {
    if (!await getPortalSession()) redirect("/login")
    redirect("/portal/products")
  }

  const { reference } = await params
  if (!OFFER_REF.test(reference)) redirect("/portal/onboarding/setup")

  const loaded = await loadSetupQuestionnaire(reference)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "active") redirect("/portal/telloya")
  if (loaded.status === "forbidden") {
    return (
      <div className="setup-questionnaire">
        <h1>Setup questions</h1>
        <StateBanner tone="pending">
          Setup questions open after payment is confirmed for this subscription.
        </StateBanner>
        <SupportLinks backHref="/portal/onboarding/setup" backLabel="Back to Setup Centre" />
      </div>
    )
  }
  if (loaded.status !== "ready") {
    return (
      <div className="setup-questionnaire">
        <h1>Setup questions</h1>
        <StateBanner tone="pending">
          We couldn&apos;t open these setup questions just now. This does not change your payment status.
        </StateBanner>
        <SupportLinks backHref="/portal/onboarding/setup" backLabel="Back to Setup Centre" />
      </div>
    )
  }

  const answers = loaded.draft?.answers ?? (() => {
    const base = emptyQuestionnaireAnswers()
    base.business.tradingName = loaded.prepopulate.tradingName
    base.business.customerFacingName = loaded.prepopulate.tradingName
    base.hours.timezone = loaded.prepopulate.timezoneHint
    base.receptionist.greeting = suggestedGreeting(loaded.prepopulate.tradingName)
    base.receptionist.spokenLanguage = "en-GB"
    base.receptionist.voicePresentation = "no_preference"
    base.notifications.primaryRecipientName = loaded.prepopulate.contactName
    base.notifications.primaryRecipientEmail = loaded.prepopulate.contactEmail
    base.calls.enquiryDetails = [
      "Caller name",
      "Telephone number",
      "Reason for calling",
      "Preferred callback time",
    ]
    return base
  })()

  return (
    <QuestionnaireForm
      reference={loaded.reference}
      businessName={loaded.businessName}
      product={loaded.product}
      prepopulate={loaded.prepopulate}
      initialAnswers={answers}
      initialUncertainty={loaded.draft?.uncertainty ?? {}}
      initialStep={loaded.draft?.currentStep ?? "business"}
      recordVersion={loaded.draft?.recordVersion ?? 0}
      draftStatus={loaded.draft?.status ?? "none"}
      submittedAt={loaded.draft?.submittedAt ?? null}
    />
  )
}
