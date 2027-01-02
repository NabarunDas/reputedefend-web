import { cache } from "react"
import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import { OFFER_REF } from "@/lib/portal/onboarding/offer-types"
import { loadSetupQuestionnaire } from "@/lib/portal/onboarding/questionnaire-load"
import {
  suggestedQuestionnaireAnswers,
} from "@/lib/portal/onboarding/questionnaire-types"
import { productsHubEnabled } from "@/lib/portal/products-hub"
import { questionnaireIdentityBinding } from "@/lib/portal/onboarding/questionnaire-identity-binding"
import { getPortalSession } from "@/lib/portal/session"
import { StateBanner, SupportLinks } from "@/components/portal-ui"
import { QuestionnaireForm } from "./questionnaire-form"

const loadQuestionnaire = cache(loadSetupQuestionnaire)

export async function generateMetadata({
  params,
}: {
  params: Promise<{ reference: string }>
}) {
  const { reference } = await params
  if (!OFFER_REF.test(reference)) return { title: "Your setup details" }
  const loaded = await loadQuestionnaire(reference)
  if (loaded.status === "ready" && loaded.draft?.status === "submitted") {
    return { title: "Your setup details" }
  }
  return { title: "Personalise your receptionist" }
}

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

  const loaded = await loadQuestionnaire(reference)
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

  const baseline = suggestedQuestionnaireAnswers(loaded.prepopulate)
  const answers = loaded.draft?.answers ?? baseline
  const session = await getPortalSession()
  const identityBinding = session
    ? questionnaireIdentityBinding({
      customerId: session.customerId,
      authUserId: session.authUserId,
      reference: loaded.reference,
    })
    : null

  return (
    <QuestionnaireForm
      reference={loaded.reference}
      identityBinding={identityBinding}
      businessName={loaded.businessName}
      product={loaded.product}
      prepopulate={loaded.prepopulate}
      initialAnswers={answers}
      baselineAnswers={baseline}
      initialUncertainty={loaded.draft?.uncertainty ?? {}}
      initialStep={loaded.draft?.currentStep ?? "business"}
      recordVersion={loaded.draft?.recordVersion ?? 0}
      draftStatus={loaded.draft?.status ?? "none"}
      submittedAt={loaded.draft?.submittedAt ?? null}
      initialLocationOverrides={loaded.draft?.locationOverrides ?? []}
      initialAssistance={loaded.assistance}
      consultation={loaded.consultation}
    />
  )
}
