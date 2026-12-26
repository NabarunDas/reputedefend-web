import { notFound, redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { isPublicCaseReference } from "@/lib/portal/cases/parse"
import { loadCustomerCase } from "@/lib/portal/cases/queries"
import { loadCustomerCasePayments } from "@/lib/portal/payments/queries"
import { loadCustomerCaseService } from "@/lib/portal/service/queries"
import { ServiceUnavailable, ServiceView } from "./service-view"

export const metadata = { title: "Service and permissions" }

export default async function CustomerCaseServicePage({ params }: { params: Promise<{ reference: string }> }) {
  if (!portalAvailable()) redirect("/")
  const { reference } = await params
  if (!isPublicCaseReference(reference)) notFound()
  const loaded = await loadCustomerCaseService(reference)
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "not_found") notFound()
  if (loaded.status === "unavailable") return <ServiceUnavailable />
  const detail = await loadCustomerCase(reference)
  const workStage = detail.status === "ready" ? detail.detail.case.workStage : null
  const payments = await loadCustomerCasePayments(reference)
  const paymentsLoaded = payments.status === "ready"
  const matchingOrder = paymentsLoaded
    ? payments.payments.case.orders.find(order => order.orderRef === loaded.service.quote?.orderReference) ?? null
    : null
  return (
    <ServiceView
      service={loaded.service}
      workStage={workStage}
      paymentOrder={matchingOrder}
      paymentsLoaded={paymentsLoaded}
    />
  )
}
