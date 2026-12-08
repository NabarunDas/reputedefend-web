import { spawn } from "node:child_process"
import { createServer, type Server } from "node:http"
import { readFileSync, existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AddressInfo } from "node:net"
import { describe, expect, it } from "vitest"
import { adminContentSecurityPolicy, controlledTestContentSecurityPolicy } from "../../../../lib/security/content-security-policy.mjs"

const chromeBinary = ["/usr/bin/google-chrome", "/usr/local/bin/google-chrome"].find(path => existsSync(path))
const sdkSource = readFileSync(new URL("../../../../node_modules/retell-client-js-sdk/dist/index.modern.mjs", import.meta.url), "utf8")
const token = "join-token-value-123456"
const callId = "call_test_gateway_01"

const livekitStub = `
export class Room { on() {} }
export const RoomEvent = {}
export const Track = { Kind: { Audio: "audio" } }
export class RemoteAudioTrack {}
export function createAudioAnalyser() { return null }
export function createLocalAudioTrack() { throw new Error("livekit audio is not the gateway path") }
export const ParticipantEvent = {}
`

const emitterStub = `
export class EventEmitter {
  #events = new Map()
  on(type, fn) {
    const list = this.#events.get(type) ?? []
    list.push(fn)
    this.#events.set(type, list)
    return this
  }
  emit(type, ...args) {
    for (const fn of this.#events.get(type) ?? []) fn(...args)
    return true
  }
}
export default EventEmitter
`

function clientPage() {
  return `<!doctype html>
<script type="importmap">
{ "imports": { "eventemitter3": "/eventemitter3.mjs", "livekit-client": "/livekit-stub.mjs", "retell-client-js-sdk": "/retell.mjs" } }
</script>
<script type="module">
import { RetellClient } from "retell-client-js-sdk"
const Original = RTCPeerConnection
window.RTCPeerConnection = function (config) {
  const peer = new Original(config)
  window.__peer = peer
  return peer
}
window.RTCPeerConnection.prototype = Original.prototype
window.__start = async () => {
  const violations = []
  document.addEventListener("securitypolicyviolation", (event) => {
    violations.push(event.effectiveDirective + " " + event.blockedURI)
  })
  const client = new RetellClient({
    key: "session",
    fetch: async (url, init) => {
      const path = new URL(String(url), "https://provider.invalid").pathname
      if (init && init.method === "POST" && path.endsWith("/v3/create-web-call")) {
        return new Response(JSON.stringify({
          call_id: ${JSON.stringify(callId)},
          access_token: ${JSON.stringify(token)},
          transport: "gateway",
          ice_servers: [{ urls: "stun:stun.l.google.com:19302" }],
          expires_at: Date.now() + 600000,
        }), { status: 201, headers: { "content-type": "application/json" } })
      }
      return new Response("blocked", { status: 403 })
    },
  })
  let status = "connecting"
  let error = ""
  const session = client.createWebCall({
    agent_id: "configured",
    transcript: false,
    hooks: {
      onStatus: (next) => { status = next },
      onError: (err) => { error = err.name + ":" + String(err.message).slice(0, 160) },
    },
  })
  const started = Date.now()
  while (Date.now() - started < 12000 && status !== "live" && !error) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  let connection = window.__peer ? window.__peer.connectionState : ""
  const mediaStarted = Date.now()
  while (status === "live" && connection !== "connected" && Date.now() - mediaStarted < 8000) {
    await new Promise(resolve => setTimeout(resolve, 100))
    connection = window.__peer ? window.__peer.connectionState : ""
  }
  window.__session = session
  window.__result = {
    status,
    error,
    violations,
    connection,
    leaked: (error + document.body.textContent).includes(${JSON.stringify(token)}),
  }
}
window.__ready = true
</script>`
}

const gatewayPage = `<!doctype html><script>
window.__pcs = new Map()
window.acceptOffer = async (sdp) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const peer = new RTCPeerConnection({ iceServers: [] })
  for (const track of stream.getTracks()) peer.addTrack(track, stream)
  const id = crypto.randomUUID()
  window.__pcs.set(id, peer)
  await peer.setRemoteDescription({ type: "offer", sdp })
  await peer.setLocalDescription(await peer.createAnswer())
  await new Promise(resolve => {
    if (peer.iceGatheringState === "complete") resolve()
    else {
      peer.addEventListener("icegatheringstatechange", () => {
        if (peer.iceGatheringState === "complete") resolve()
      })
      setTimeout(resolve, 1000)
    }
  })
  return { session_id: id, sdp: peer.localDescription.sdp }
}
window.addCandidate = async (id, candidate) => {
  const peer = window.__pcs.get(id)
  if (peer && candidate) await peer.addIceCandidate(candidate)
  return true
}
</script>`

function listen(): Promise<{ server: Server; url: string }> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname
    if (path === "/retell.mjs") {
      response.writeHead(200, { "content-type": "text/javascript; charset=utf-8" })
      response.end(sdkSource)
      return
    }
    if (path === "/eventemitter3.mjs") {
      response.writeHead(200, { "content-type": "text/javascript; charset=utf-8" })
      response.end(emitterStub)
      return
    }
    if (path === "/livekit-stub.mjs") {
      response.writeHead(200, { "content-type": "text/javascript; charset=utf-8" })
      response.end(livekitStub)
      return
    }
    if (path === "/gateway") {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "permissions-policy": "camera=(), microphone=(self), geolocation=()",
      })
      response.end(gatewayPage)
      return
    }
    const allowed = path === "/allowed"
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": allowed ? controlledTestContentSecurityPolicy() : adminContentSecurityPolicy(),
      "permissions-policy": "camera=(), microphone=(self), geolocation=()",
    })
    response.end(clientPage())
  })
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo
      resolve({ server, url: `http://127.0.0.1:${address.port}` })
    })
  })
}

type ChromeSession = {
  send: (method: string, params?: Record<string, unknown>) => Promise<unknown>
  waitFor: (predicate: (method: string, params: Record<string, unknown>) => boolean, timeoutMs?: number) => Promise<{ method: string; params: Record<string, unknown> }>
  close: () => void
}

function openSocket(socketUrl: string): Promise<ChromeSession> {
  const socket = new WebSocket(socketUrl)
  let next = 1
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  const events: Array<{ method: string; params: Record<string, unknown> }> = []
  const waiters: Array<{ predicate: (method: string, params: Record<string, unknown>) => boolean; resolve: (event: { method: string; params: Record<string, unknown> }) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }> = []
  socket.addEventListener("message", event => {
    const message = JSON.parse(String(event.data)) as { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message?: string } }
    if (message.id) {
      const waiter = pending.get(message.id)
      if (!waiter) return
      pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message ?? "Chrome command failed"))
      else waiter.resolve(message.result)
      return
    }
    if (!message.method) return
    const params = message.params ?? {}
    const match = waiters.findIndex(waiter => waiter.predicate(message.method!, params))
    if (match >= 0) {
      const [waiter] = waiters.splice(match, 1)
      clearTimeout(waiter.timer)
      waiter.resolve({ method: message.method, params })
      return
    }
    events.push({ method: message.method, params })
  })
  return new Promise((resolve, reject) => {
    socket.addEventListener("open", () => resolve({
      close: () => socket.close(),
      send: (method, params) => {
        const id = next++
        const result = new Promise((done, fail) => pending.set(id, { resolve: done, reject: fail }))
        socket.send(JSON.stringify({ id, method, params }))
        return result
      },
      waitFor: (predicate, timeoutMs = 15000) => {
        const existing = events.findIndex(event => predicate(event.method, event.params))
        if (existing >= 0) return Promise.resolve(events.splice(existing, 1)[0]!)
        return new Promise((done, fail) => {
          const timer = setTimeout(() => {
            const index = waiters.findIndex(waiter => waiter.resolve === done)
            if (index >= 0) waiters.splice(index, 1)
            fail(new Error("Chrome event timed out"))
          }, timeoutMs)
          waiters.push({ predicate, resolve: done, reject: fail, timer })
        })
      },
    }))
    socket.addEventListener("error", () => reject(new Error("Chrome debugger socket failed")))
  })
}

async function launch(url: string) {
  const profile = await mkdtemp(join(tmpdir(), "retell-gateway-"))
  const chrome = spawn(chromeBinary!, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--no-first-run",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    url,
  ], { stdio: ["ignore", "ignore", "pipe"] })
  const endpoint = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome did not open a debugger port")), 15000)
    chrome.stderr?.on("data", (chunk: Buffer) => {
      const match = String(chunk).match(/DevTools listening on ws:\/\/(127\.0\.0\.1:\d+)/)
      if (!match) return
      clearTimeout(timer)
      resolve(`http://${match[1]}`)
    })
  })
  const targets = await fetch(`${endpoint}/json/list`).then(response => response.json()) as Array<{ type: string; webSocketDebuggerUrl: string; url: string }>
  const page = targets.find(target => target.type === "page" && target.url.startsWith(url)) ?? targets.find(target => target.type === "page")
  if (!page) throw new Error("Chrome did not open the client page")
  const session = await openSocket(page.webSocketDebuggerUrl)
  return {
    endpoint,
    session,
    async stop() {
      session.close()
      chrome.kill("SIGKILL")
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
    },
  }
}

function headerValue(headers: Record<string, string> | Array<{ name: string; value: string }>, name: string) {
  const entries = Array.isArray(headers) ? headers.map(header => [header.name, header.value] as const) : Object.entries(headers)
  return entries.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? ""
}

async function fulfill(session: ChromeSession, requestId: string, status: number, body: string, origin: string) {
  await session.send("Fetch.fulfillRequest", {
    requestId,
    responseCode: status,
    responseHeaders: [
      { name: "access-control-allow-origin", value: origin },
      { name: "access-control-allow-headers", value: "authorization, content-type, x-retell-client-js-sdk-version" },
      { name: "access-control-allow-methods", value: "GET, POST, PATCH, DELETE, OPTIONS" },
      { name: "content-type", value: "application/json" },
    ],
    body: Buffer.from(body).toString("base64"),
  })
}

describe("installed retell gateway contract", () => {
  it("signals through api.retellai.com and not through the server adapter", () => {
    expect(sdkSource).toContain("https://api.retellai.com")
    expect(sdkSource).toContain("/webrtc-proxy/")
    expect(sdkSource).toContain("/v1/webrtc/sessions")
    expect(sdkSource).toContain("gateway WHIP POST failed")
    expect(sdkSource).not.toContain("TELLOYA_RETELL")
  })
})

describe.skipIf(!chromeBinary)("mocked retell gateway in Chrome", () => {
  it("joins when the setup document allows the signalling origin and blocks it otherwise", async () => {
    const page = await listen()
    const allowed = await launch(`${page.url}/allowed`)
    const requests: Array<{ method: string; url: string; authorization: string; body: string }> = []
    let sessionId = ""
    try {
      const gatewayTarget = await fetch(`${allowed.endpoint}/json/new?${encodeURIComponent(`${page.url}/gateway`)}`, { method: "PUT" }).then(response => response.json()) as { webSocketDebuggerUrl: string }
      const gateway = await openSocket(gatewayTarget.webSocketDebuggerUrl)
      const gatewayReady = Date.now()
      while (Date.now() - gatewayReady < 5000) {
        const ready = await gateway.send("Runtime.evaluate", { expression: "typeof window.acceptOffer === 'function'", returnByValue: true }) as { result?: { value?: boolean } }
        if (ready.result?.value) break
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      await allowed.session.send("Fetch.enable", { patterns: [{ urlPattern: "https://api.retellai.com/*" }] })
      const origin = page.url
      let serveError = ""
      void (async () => {
        for (;;) {
          const event = await allowed.session.waitFor(method => method === "Fetch.requestPaused", 20000)
          const params = event.params as { requestId: string; request: { url: string; method: string; headers: Record<string, string>; postData?: string; hasPostData?: boolean } }
          const request = params.request
          if (!request.postData && request.hasPostData) {
            const posted = await allowed.session.send("Fetch.getRequestPostData", { requestId: params.requestId }) as { postData?: string }
            request.postData = posted.postData ?? ""
          }
          requests.push({
            method: request.method,
            url: request.url,
            authorization: headerValue(request.headers, "authorization"),
            body: request.postData ?? "",
          })
          if (request.method === "OPTIONS") {
            await fulfill(allowed.session, params.requestId, 204, "", origin)
            continue
          }
          if (request.method === "POST" && request.url.endsWith("/v1/webrtc/sessions")) {
            const offer = JSON.parse(request.postData ?? "{}") as { identity?: string; sdp?: string }
            const answer = await gateway.send("Runtime.evaluate", {
              expression: `window.acceptOffer(${JSON.stringify(offer.sdp ?? "")})`,
              awaitPromise: true,
              returnByValue: true,
            }) as { result?: { value?: { session_id: string; sdp: string } }; exceptionDetails?: { text?: string } }
            if (answer.exceptionDetails || !answer.result?.value?.sdp) throw new Error(answer.exceptionDetails?.text ?? "gateway did not answer")
            sessionId = answer.result.value.session_id
            await fulfill(allowed.session, params.requestId, 201, JSON.stringify(answer.result.value), origin)
            continue
          }
          if (request.method === "PATCH") {
            const patch = JSON.parse(request.postData ?? "{}") as { candidate?: RTCIceCandidateInit }
            if (patch.candidate && sessionId) {
              await gateway.send("Runtime.evaluate", {
                expression: `window.addCandidate(${JSON.stringify(sessionId)}, ${JSON.stringify(patch.candidate)})`,
                awaitPromise: true,
                returnByValue: true,
              })
            }
            await fulfill(allowed.session, params.requestId, 204, "", origin)
            continue
          }
          if (request.method === "DELETE") {
            await fulfill(allowed.session, params.requestId, 204, "", origin)
            continue
          }
          await fulfill(allowed.session, params.requestId, 404, "", origin)
        }
      })().catch(error => { serveError = error instanceof Error ? error.message : String(error) })
      await evaluateReady(allowed.session)
      await allowed.session.send("Runtime.evaluate", { expression: "window.__start()", awaitPromise: true })
      const result = await waitForResult(allowed.session)
      const observed = { status: result.status, error: result.error, violations: result.violations, requests: requests.map(request => `${request.method} ${request.url}`), serveError }
      expect(observed.status, JSON.stringify(observed)).toBe("live")
      expect(result.connection).toBe("connected")
      expect(result.error).toBe("")
      expect(result.violations).toEqual([])
      expect(result.leaked).toBe(false)
      const post = requests.find(request => request.method === "POST")
      expect(post?.url).toBe(`https://api.retellai.com/webrtc-proxy/${callId}/v1/webrtc/sessions`)
      expect(post?.authorization).toBe(`Bearer ${token}`)
      expect(post?.body).toContain("\"identity\":\"client\"")
      expect(post?.body).not.toContain("TELLOYA_RETELL")
      expect(requests.some(request => request.authorization.includes("TELLOYA"))).toBe(false)
      gateway.close()
    } finally {
      await allowed.stop()
      page.server.close()
    }

    const blockedPage = await listen()
    const blocked = await launch(`${blockedPage.url}/blocked`)
    const blockedRequests: string[] = []
    try {
      await blocked.session.send("Fetch.enable", { patterns: [{ urlPattern: "https://api.retellai.com/*" }] })
      const watch = (async () => {
        for (;;) {
          const event = await blocked.session.waitFor(method => method === "Fetch.requestPaused", 8000)
          const params = event.params as { request: { url: string } }
          blockedRequests.push(params.request.url)
        }
      })()
      watch.catch(() => undefined)
      await evaluateReady(blocked.session)
      await blocked.session.send("Runtime.evaluate", { expression: "window.__start()", awaitPromise: true })
      const result = await waitForResult(blocked.session)
      expect(result.status).not.toBe("live")
      expect(result.connection).not.toBe("connected")
      expect(result.violations.some(violation => violation.startsWith("connect-src https://api.retellai.com"))).toBe(true)
      expect(result.leaked).toBe(false)
      expect(blockedRequests).toEqual([])
    } finally {
      await blocked.stop()
      blockedPage.server.close()
    }
  }, 40000)
})

async function evaluateReady(session: ChromeSession) {
  const started = Date.now()
  while (Date.now() - started < 10000) {
    const ready = await session.send("Runtime.evaluate", { expression: "window.__ready === true", returnByValue: true }) as { result?: { value?: boolean } }
    if (ready.result?.value) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error("the controlled call page did not load the installed SDK")
}

async function waitForResult(session: ChromeSession) {
  const started = Date.now()
  while (Date.now() - started < 20000) {
    const evaluated = await session.send("Runtime.evaluate", { expression: "window.__result", returnByValue: true }) as { result?: { value?: { status: string; error: string; violations: string[]; connection: string; leaked: boolean } } }
    if (evaluated.result?.value) return evaluated.result.value
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error("the controlled call did not report a result")
}
