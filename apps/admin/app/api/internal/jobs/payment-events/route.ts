import { runProductionPaymentEventRequest } from "@/lib/jobs/payment-events"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const GET = runProductionPaymentEventRequest
