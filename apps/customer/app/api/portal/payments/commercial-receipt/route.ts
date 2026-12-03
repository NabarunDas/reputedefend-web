import { NextRequest } from "next/server"
import { portalCommercialReceiptDownload } from "@/lib/portal/payments/commercial-receipt"

export const runtime = "nodejs"

export function GET(request: NextRequest) {
  return portalCommercialReceiptDownload(request)
}
