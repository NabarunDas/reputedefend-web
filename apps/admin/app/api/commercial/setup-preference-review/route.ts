import { NextRequest } from "next/server"
import { adminPreferenceReviewCommand, loadAdminPreferenceReview } from "@/lib/commercial/setup-preference-review"

export const GET = (request: NextRequest) => loadAdminPreferenceReview(request)
export const POST = (request: NextRequest) => adminPreferenceReviewCommand(request)
