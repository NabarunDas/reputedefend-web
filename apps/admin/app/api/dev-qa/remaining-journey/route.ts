import { NextRequest } from "next/server"
import { remainingJourneyCommand } from "@/lib/dev-qa/remaining-journey-command"

export const runtime = "nodejs"
export async function POST(request: NextRequest) {
  return remainingJourneyCommand(request)
}
