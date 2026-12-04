import { NextRequest } from "next/server"
import { adminSetupAssistanceCommand, loadAdminSetupAssistance } from "@/lib/commercial/setup-assistance-admin"

export const GET = (request: NextRequest) => loadAdminSetupAssistance(request)
export const POST = (request: NextRequest) => adminSetupAssistanceCommand(request)
