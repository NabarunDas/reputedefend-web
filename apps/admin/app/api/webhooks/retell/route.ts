import { handleRetellWebhook } from "@/lib/commercial/retell-webhook"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  return handleRetellWebhook(request as never)
}
