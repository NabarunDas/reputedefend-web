import { describe, expect, it } from "vitest"
import {
  CLEAN_DEV_SUPABASE_PROJECT_REF,
  CLEAN_DEV_SUPABASE_URL,
  DEV_SUPABASE_PROJECT_REF,
  DEV_SUPABASE_URL,
  PROD_SUPABASE_PROJECT_REF,
  ROLLBACK_DEV_SUPABASE_URL,
  isDevSupabaseHostname,
  isDevSupabaseProjectUrl,
  isDevSupabaseUrl,
  isProdSupabaseHostname,
  isProdSupabaseUrl,
} from "./projects"

describe("supabase project pins", () => {
  it("pins active DEV to clean DEV and keeps Production distinct", () => {
    expect(DEV_SUPABASE_PROJECT_REF).toBe(CLEAN_DEV_SUPABASE_PROJECT_REF)
    expect(DEV_SUPABASE_URL).toBe(CLEAN_DEV_SUPABASE_URL)
    expect(PROD_SUPABASE_PROJECT_REF).toBe("cxwwekdzkkjjbiyofrov")
    expect(CLEAN_DEV_SUPABASE_PROJECT_REF).not.toBe(PROD_SUPABASE_PROJECT_REF)
  })

  it("accepts clean and rollback DEV origins with optional trailing slash", () => {
    expect(isDevSupabaseUrl(CLEAN_DEV_SUPABASE_URL)).toBe(true)
    expect(isDevSupabaseUrl(`${CLEAN_DEV_SUPABASE_URL}/`)).toBe(true)
    expect(isDevSupabaseUrl(ROLLBACK_DEV_SUPABASE_URL)).toBe(true)
    expect(isDevSupabaseUrl(`${ROLLBACK_DEV_SUPABASE_URL}/`)).toBe(true)
    expect(isDevSupabaseUrl(`https://${PROD_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(false)
    expect(isDevSupabaseUrl(`${CLEAN_DEV_SUPABASE_URL}/rest/v1`)).toBe(false)
  })

  it("matches DEV hostnames for config gates that allow paths", () => {
    expect(isDevSupabaseHostname(`${CLEAN_DEV_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(true)
    expect(isDevSupabaseProjectUrl(`${CLEAN_DEV_SUPABASE_URL}/rest/v1`)).toBe(true)
    expect(isDevSupabaseProjectUrl(`https://${PROD_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(false)
    expect(isProdSupabaseHostname(`${PROD_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(true)
    expect(isProdSupabaseHostname(`${CLEAN_DEV_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(false)
    expect(isProdSupabaseUrl(`https://${PROD_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(true)
    expect(isProdSupabaseUrl(`https://${CLEAN_DEV_SUPABASE_PROJECT_REF}.supabase.co`)).toBe(false)
  })
})
