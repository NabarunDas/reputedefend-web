import { NextRequest } from "next/server"
import { adminSetupAssistanceCommand } from "@/lib/commercial/setup-assistance-admin"

export const POST = (request: NextRequest) => adminSetupAssistanceCommand(request)
