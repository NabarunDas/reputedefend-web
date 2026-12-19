import { NextRequest } from "next/server"
import { loadManagedNumberSetup, managedNumberSetupCommand } from "@/lib/commercial/managed-number-setup-command"

export const runtime = "nodejs"

export const GET = (request: NextRequest) => loadManagedNumberSetup(request)
export const POST = (request: NextRequest) => managedNumberSetupCommand(request)
