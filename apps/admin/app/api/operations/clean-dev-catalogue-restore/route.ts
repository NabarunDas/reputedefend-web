import { NextRequest } from "next/server"
import { cleanDevCatalogueRestoreCommand } from "@/lib/ops/dev-clean-r2-restore-command"

export const runtime = "nodejs"
export async function POST(request: NextRequest) {
  return cleanDevCatalogueRestoreCommand(request)
}
