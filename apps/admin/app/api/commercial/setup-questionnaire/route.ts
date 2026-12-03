import { NextRequest } from "next/server"
import { adminSetupQuestionnaireCommand, loadAdminSetupQuestionnaire } from "@/lib/commercial/setup-questionnaire"

export const GET = (request: NextRequest) => loadAdminSetupQuestionnaire(request)
export const POST = (request: NextRequest) => adminSetupQuestionnaireCommand(request)
