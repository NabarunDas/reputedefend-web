import { NextRequest } from "next/server"
import { questionnaireAuthorityGet } from "@/lib/portal/onboarding/questionnaire-authority"

export const runtime = "nodejs"

export function GET(request: NextRequest) {
  return questionnaireAuthorityGet(request)
}
