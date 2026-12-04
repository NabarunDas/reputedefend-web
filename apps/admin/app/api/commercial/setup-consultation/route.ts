import { NextRequest } from "next/server"
import { adminSetupConsultationCommand, loadAdminSetupConsultation } from "@/lib/commercial/setup-consultation"

export const GET = (request: NextRequest) => loadAdminSetupConsultation(request)
export const POST = (request: NextRequest) => adminSetupConsultationCommand(request)
