import { NextRequest } from "next/server"
import { adminSetupConsultationCommand } from "@/lib/commercial/setup-consultation"

export const POST = (request: NextRequest) => adminSetupConsultationCommand(request)
