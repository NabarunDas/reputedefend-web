import { NextRequest } from "next/server"
import { telloyaConnectionDiscussionCommand } from "@/lib/commercial/telloya-connection-discussion-command"

export const runtime = "nodejs"

export const POST = (request: NextRequest) => telloyaConnectionDiscussionCommand(request)
