import { NextRequest } from "next/server"
import { releaseTestNumberCommand } from "@/lib/commercial/release-test-number"

export const POST = (request: NextRequest) => releaseTestNumberCommand(request)
