import { NextRequest } from "next/server"
import { adoptSetupPreferencesCommand } from "@/lib/commercial/adopt-setup-preferences"

export const POST = (request: NextRequest) => adoptSetupPreferencesCommand(request)
