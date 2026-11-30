/* PAY-ENV-05B DEV Preview operator form config refresh: Production remains unavailable. */
import { isDevSupabaseUrl } from "../../../../lib/supabase/projects"

/** Secure DEV/develop-only pilot control. Production and other Preview branches never expose it. */
export function devEstablishmentEditorEnabled(env: Record<string,string|undefined> = process.env) {
  return env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF === "develop"
    && isDevSupabaseUrl(env.SUPABASE_URL)
    && env.DEV_BUSINESS_ESTABLISHMENT_EDITOR_ENABLED === "true"
}
