import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
const mocks = vi.hoisted(() => ({rpc:vi.fn(), send:vi.fn(), verify:vi.fn(), revoke:vi.fn()}))
vi.mock("@/lib/auth/backend", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/auth/backend")>(),
  backend: () => ({rpc:mocks.rpc, identity:{auth:{signInWithOtp:mocks.send,verifyOtp:mocks.verify}},revokeProviderSession:mocks.revoke}),
}))
import { POST } from "./route"
import { challengeCookie, sessionCookie } from "@/lib/auth/config"
const origin = "https://admin.profilerelaunch.com"
const uid = "11111111-1111-4111-8111-111111111111"
function call(action:string, body:unknown={}, headers:Record<string,string>={}) {
  return POST(new NextRequest(`${origin}/auth/${action}`, {method:"POST",headers:{origin,"content-type":"application/json",cookie:`${challengeCookie}=${"a".repeat(64)}; ${sessionCookie}=${"b".repeat(64)}`,...headers},body:JSON.stringify(body)}),{params:Promise.resolve({action})})
}
beforeEach(()=> {
  vi.stubEnv("ADMIN_AUTH_ENABLED","true");vi.stubEnv("ADMIN_ORIGIN",origin)
  vi.stubEnv("SUPABASE_URL","https://example.supabase.co");vi.stubEnv("SUPABASE_SECRET_KEY","test-secret");vi.stubEnv("SUPABASE_PUBLISHABLE_KEY","test-publishable")
  vi.resetAllMocks()
  mocks.rpc.mockResolvedValue(uid);mocks.send.mockResolvedValue({error:null});mocks.revoke.mockResolvedValue({error:null})
  mocks.verify.mockResolvedValue({error:null,data:{session:{access_token:"provider-token"},user:{id:uid,email:"admin@profilerelaunch.com",email_confirmed_at:"2026-09-17"}}})
})
afterEach(()=>vi.unstubAllEnvs())
describe("admin OTP routes",()=> {
  it("sends only to the fixed admin and cannot create accounts",async()=> {
    const result=await call("send",{email:"attacker@example.com",role:"OWNER"})
    expect(result.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledWith({email:"admin@profilerelaunch.com",options:{shouldCreateUser:false}})
    expect(result.headers.get("set-cookie")).toMatch(/HttpOnly/)
    expect(result.headers.get("set-cookie")).toMatch(/SameSite=strict/i)
    expect(result.headers.get("set-cookie")).not.toMatch(/Domain=/)
    expect(result.headers.get("cache-control")).toContain("no-store")
  })
  it.each(["https://evil.example", "null", ""])("rejects bad origin %s before provider access",async bad=> {
    expect((await call("send",{}, {origin:bad})).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it("accepts the Vercel deployment URL as a trusted Preview origin", async()=> {
    const deploymentOrigin = "https://profilerelaunch-admin-random-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV","preview")
    vi.stubEnv("VERCEL_BRANCH_URL","profilerelaunch-admin-git-preview-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL","profilerelaunch-admin-random-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL","https://zxrpyhqjlkkyjphctiam.supabase.co")
    const request = new NextRequest(`${deploymentOrigin}/auth/send`, {
      method:"POST",
      headers:{origin:deploymentOrigin,"content-type":"application/json"},
      body:"{}",
    })
    const result = await POST(request,{params:Promise.resolve({action:"send"})})
    expect(result.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledOnce()
  })
  it("accepts Preview Auth against clean DEV without the legacy opt-in", async()=> {
    const deploymentOrigin = "https://profilerelaunch-admin-random-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV","preview")
    vi.stubEnv("VERCEL_BRANCH_URL","profilerelaunch-admin-git-preview-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL","profilerelaunch-admin-random-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL","https://zxrpyhqjlkkyjphctiam.supabase.co")
    const request = new NextRequest(`${deploymentOrigin}/auth/send`, {
      method:"POST",
      headers:{origin:deploymentOrigin,"content-type":"application/json"},
      body:"{}",
    })
    const result = await POST(request,{params:Promise.resolve({action:"send"})})
    expect(result.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledOnce()
  })
  it("fails closed when not configured",async()=> {
    vi.stubEnv("ADMIN_AUTH_ENABLED","false")
    expect((await call("send")).status).toBe(503);expect(mocks.send).not.toHaveBeenCalled()
  })
  it("does not send when the database rejects or is unavailable",async()=> {
    mocks.rpc.mockResolvedValue(null)
    expect((await call("send")).status).toBe(429)
    mocks.rpc.mockRejectedValue(new Error("private database details"))
    const response=await call("send")
    expect(response.status).toBe(503);expect(await response.text()).not.toContain("private database")
    expect(mocks.send).not.toHaveBeenCalled()
  })
  it("does not create a challenge cookie on email failure",async()=> {
    mocks.send.mockResolvedValue({error:{message:"provider secret"}})
    const response=await call("send")
    expect(response.status).toBe(503);expect(response.headers.get("set-cookie")).toBeNull()
  })
  it("rejects guesses without a challenge and malformed codes",async()=> {
    expect((await call("verify",{code:"12345678"},{cookie:""})).status).toBe(400)
    expect((await call("verify",{code:"123456"})).status).toBe(400)
    expect((await call("verify",{code:"abc"})).status).toBe(400)
    expect(mocks.verify).not.toHaveBeenCalled()
  })
  it("does not call Supabase when attempts are exhausted",async()=> {
    mocks.rpc.mockResolvedValue(null)
    expect((await call("verify",{code:"12345678"})).status).toBe(429)
    expect(mocks.verify).not.toHaveBeenCalled()
  })
  it("rejects invalid provider codes without issuing a session",async()=> {
    mocks.verify.mockResolvedValue({error:{message:"expired"},data:{}})
    const r=await call("verify",{code:"12345678"})
    expect(r.status).toBe(401);expect(r.headers.get("set-cookie")).toBeNull()
  })
  it("rejects a valid OTP for an identity other than the bound admin",async()=> {
    mocks.verify.mockResolvedValue({error:null,data:{session:{access_token:"secret"},user:{id:"another-user",email:"admin@profilerelaunch.com",email_confirmed_at:"yes"}}})
    expect((await call("verify",{code:"12345678"})).status).toBe(403)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
  it("issues only opaque cookie, hashes token in database and revokes provider session",async()=> {
    mocks.rpc.mockResolvedValueOnce(uid).mockResolvedValueOnce(true)
    const r=await call("verify",{code:"12345678"})
    expect(r.status).toBe(200)
    expect(mocks.revoke).toHaveBeenCalledWith("provider-token")
    expect(r.headers.get("set-cookie")).toMatch(new RegExp(`${sessionCookie}=[a-f0-9]{64}`))
    const token=r.cookies.get(sessionCookie)!.value
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain(token)
    expect(await r.text()).not.toContain("provider-token")
  })
  it("fails closed if challenge completion loses a race",async()=> {
    mocks.rpc.mockResolvedValueOnce(uid).mockResolvedValueOnce(false)
    const r=await call("verify",{code:"12345678"})
    expect(r.status).toBe(401);expect(r.headers.get("set-cookie")).toBeNull()
  })
  it("revokes server session before deleting cookie",async()=> {
    mocks.rpc.mockResolvedValue(true)
    const r=await call("logout-all")
    expect(r.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith("admin_revoke_sessions_v1",expect.objectContaining({p_all:true}))
    expect(r.headers.get("set-cookie")).toContain("Max-Age=0")
    mocks.rpc.mockRejectedValue(new Error("offline"))
    const failed=await call("logout")
    expect(failed.status).toBe(503);expect(failed.headers.get("set-cookie")).toBeNull()
  })
  it("bounds request size",async()=> {
    expect((await call("send",{large:"x".repeat(4100)})).status).toBe(413)
    expect((await call("verify",{code:"1".repeat(1100)})).status).toBe(413)
  })
  it("sends OTP on an explicitly authorised clean-DEV Preview deployment", async()=> {
    const deploymentOrigin = "https://profilerelaunch-admin-random-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV","preview")
    vi.stubEnv("VERCEL_BRANCH_URL","profilerelaunch-admin-git-preview-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL","profilerelaunch-admin-random-clientcove.vercel.app")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF","ops/clean-dev-admin-auth-preview")
    vi.stubEnv("ADMIN_CLEAN_DEV_PREVIEW_AUTH","true")
    vi.stubEnv("ADMIN_CLEAN_DEV_PREVIEW_BRANCH","ops/clean-dev-admin-auth-preview")
    vi.stubEnv("SUPABASE_URL","https://zxrpyhqjlkkyjphctiam.supabase.co")
    const request = new NextRequest(`${deploymentOrigin}/auth/send`, {
      method:"POST",
      headers:{origin:deploymentOrigin,"content-type":"application/json"},
      body:"{}",
    })
    const result = await POST(request,{params:Promise.resolve({action:"send"})})
    expect(result.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledWith({email:"admin@profilerelaunch.com",options:{shouldCreateUser:false}})
  })
  it("verifies OTP and issues a session on authorised clean-DEV Preview", async()=> {
    const deploymentOrigin = "https://profilerelaunch-admin-random-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV","preview")
    vi.stubEnv("VERCEL_BRANCH_URL","profilerelaunch-admin-git-preview-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL","profilerelaunch-admin-random-clientcove.vercel.app")
    vi.stubEnv("VERCEL_GIT_COMMIT_REF","ops/clean-dev-admin-auth-preview")
    vi.stubEnv("ADMIN_CLEAN_DEV_PREVIEW_AUTH","true")
    vi.stubEnv("ADMIN_CLEAN_DEV_PREVIEW_BRANCH","ops/clean-dev-admin-auth-preview")
    vi.stubEnv("SUPABASE_URL","https://zxrpyhqjlkkyjphctiam.supabase.co")
    mocks.rpc.mockResolvedValueOnce(uid).mockResolvedValueOnce(true)
    const request = new NextRequest(`${deploymentOrigin}/auth/verify`, {
      method:"POST",
      headers:{
        origin:deploymentOrigin,
        "content-type":"application/json",
        cookie:`${challengeCookie}=${"a".repeat(64)}`,
      },
      body:JSON.stringify({code:"12345678"}),
    })
    const result = await POST(request,{params:Promise.resolve({action:"verify"})})
    expect(result.status).toBe(200)
    expect(result.headers.get("set-cookie")).toMatch(new RegExp(`${sessionCookie}=[a-f0-9]{64}`))
    expect(mocks.revoke).toHaveBeenCalledWith("provider-token")
  })
  it("accepts Preview Auth against clean DEV without the legacy opt-in", async()=> {
    const deploymentOrigin = "https://profilerelaunch-admin-random-clientcove.vercel.app"
    vi.stubEnv("VERCEL_ENV","preview")
    vi.stubEnv("VERCEL_BRANCH_URL","profilerelaunch-admin-git-preview-clientcove.vercel.app")
    vi.stubEnv("VERCEL_URL","profilerelaunch-admin-random-clientcove.vercel.app")
    vi.stubEnv("SUPABASE_URL","https://zxrpyhqjlkkyjphctiam.supabase.co")
    const request = new NextRequest(`${deploymentOrigin}/auth/send`, {
      method:"POST",
      headers:{origin:deploymentOrigin,"content-type":"application/json"},
      body:"{}",
    })
    const result = await POST(request,{params:Promise.resolve({action:"send"})})
    expect(result.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledOnce()
  })
})

describe("admin OTP Turnstile", () => {
  function enableTurnstile() {
    vi.stubEnv("ADMIN_TURNSTILE_ENABLED", "true")
    vi.stubEnv("ADMIN_TURNSTILE_SITE_KEY", "site-admin-live")
    vi.stubEnv("ADMIN_TURNSTILE_SECRET_KEY", "secret-admin-live")
    vi.stubEnv("ADMIN_TURNSTILE_HOSTNAMES", "admin.profilerelaunch.com")
  }

  afterEach(() => vi.unstubAllGlobals())

  it("rejects send without a token before the OTP provider is touched", async () => {
    enableTurnstile()
    const fetchImpl = vi.fn()
    vi.stubGlobal("fetch", fetchImpl)
    const result = await call("send", {})
    expect(result.status).toBe(403)
    expect(await result.json()).toEqual({ message: "Please complete the security check and try again." })
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(mocks.send).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("sends OTP after a matching hostname and action, and does not challenge verify or logout", async () => {
    enableTurnstile()
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, hostname: "admin.profilerelaunch.com", action: "admin_login" }),
    }))
    const sent = await call("send", { turnstileToken: "ok-token" })
    expect(sent.status).toBe(200)
    expect(mocks.send).toHaveBeenCalledOnce()

    mocks.send.mockClear()
    const verified = await call("verify", { code: "12345678" })
    expect(verified.status).toBe(200)
    expect(mocks.verify).toHaveBeenCalledOnce()
    const loggedOut = await call("logout")
    expect(loggedOut.status).toBe(200)
  })
})
