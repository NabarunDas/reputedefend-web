import { NextRequest } from "next/server"
import { continueInviteHandoff } from "@/lib/portal/invite-handoff"
export const runtime = "nodejs"
export async function GET(request: NextRequest) { return continueInviteHandoff(request) }
