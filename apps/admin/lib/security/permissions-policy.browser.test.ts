import { spawn, type ChildProcess } from "node:child_process"
import { createServer, type Server } from "node:http"
import { mkdtemp, rm } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { AddressInfo } from "node:net"
import { describe, expect, it } from "vitest"

const chromeBinary = ["/usr/bin/google-chrome", "/usr/local/bin/google-chrome"].find(path => existsSync(path))

type Probe = { allowed: boolean; joined: boolean; error: string; camera?: boolean; geolocation?: boolean }

function listen(policy: string): Promise<{ server: Server; url: string }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Permissions-Policy": policy,
    })
    response.end("<!doctype html><title>controlled microphone</title>")
  })
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo
      resolve({ server, url: `http://127.0.0.1:${address.port}/` })
    })
  })
}

async function chromeProbe(url: string): Promise<Probe> {
  const profile = await mkdtemp(join(tmpdir(), "mic-policy-"))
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
  try {
    const endpoint = await debuggerEndpoint(chrome)
    const targets = await fetch(`${endpoint}/json/list`).then(response => response.json()) as Array<{ type: string; webSocketDebuggerUrl: string; url: string }>
    const page = targets.find(target => target.type === "page" && target.url.startsWith(url))
      ?? targets.find(target => target.type === "page")
    if (!page) throw new Error("Chrome did not open a page")
    return await evaluate(page.webSocketDebuggerUrl, url)
  } finally {
    chrome.kill("SIGKILL")
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
  }
}

function debuggerEndpoint(chrome: ChildProcess): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Chrome did not open a debugger port")), 15000)
    chrome.stderr?.on("data", (chunk: Buffer) => {
      const match = String(chunk).match(/DevTools listening on ws:\/\/(127\.0\.0\.1:\d+)/)
      if (!match) return
      clearTimeout(timer)
      resolve(`http://${match[1]}`)
    })
    chrome.on("exit", code => {
      clearTimeout(timer)
      reject(new Error(`Chrome exited before the debugger opened (${code})`))
    })
  })
}

function evaluate(socketUrl: string, url: string): Promise<Probe> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl)
    const timer = setTimeout(() => {
      socket.close()
      reject(new Error("Chrome did not report the microphone result"))
    }, 15000)
    const expression = `(() => {
      if (location.href !== ${JSON.stringify(url)}) return { allowed: false, joined: false, error: "not-loaded" }
      const policy = document.permissionsPolicy || document.featurePolicy
      const allowed = policy.allowsFeature("microphone")
      return navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
        const joined = stream.getAudioTracks().length > 0
        for (const track of stream.getTracks()) track.stop()
        return { allowed, joined, error: "", camera: policy.allowsFeature("camera"), geolocation: policy.allowsFeature("geolocation") }
      }).catch(error => ({ allowed, joined: false, error: error.name, camera: policy.allowsFeature("camera"), geolocation: policy.allowsFeature("geolocation") }))
    })()`
    let attempt = 2
    const ask = () => {
      socket.send(JSON.stringify({
        id: attempt,
        method: "Runtime.evaluate",
        params: { awaitPromise: true, returnByValue: true, expression },
      }))
    }
    socket.addEventListener("open", () => {
      socket.send(JSON.stringify({ id: 1, method: "Page.enable" }))
    })
    socket.addEventListener("message", event => {
      const message = JSON.parse(String(event.data)) as {
        id?: number
        method?: string
        result?: { result?: { value?: Probe } }
        error?: { message?: string }
      }
      if (message.id === 1) {
        ask()
        return
      }
      if (message.id !== attempt) return
      const value = message.result?.result?.value
      if (value && typeof value.allowed !== "boolean") {
        clearTimeout(timer)
        socket.close()
        reject(new Error(`unexpected microphone probe: ${JSON.stringify(message).slice(0, 800)}`))
        return
      }
      if (!value || value.error === "not-loaded") {
        if (attempt > 6) {
          clearTimeout(timer)
          socket.close()
          reject(new Error(`microphone probe was not ready: ${JSON.stringify(message.result ?? message.error)}`))
          return
        }
        attempt += 1
        setTimeout(ask, 200)
        return
      }
      clearTimeout(timer)
      socket.close()
      if (message.error) reject(new Error(message.error.message ?? "Chrome evaluation failed"))
      else resolve(value)
    })
    socket.addEventListener("error", () => {
      clearTimeout(timer)
      reject(new Error("Chrome debugger socket failed"))
    })
  })
}

describe.skipIf(!chromeBinary)("document microphone permission", () => {
  it("blocks the microphone when the page policy is empty, even with a fake device", async () => {
    const page = await listen("camera=(), microphone=(), geolocation=()")
    try {
      const result = await chromeProbe(page.url)
      expect(result.allowed).toBe(false)
      expect(result.joined).toBe(false)
      expect(result.camera).toBe(false)
      expect(result.geolocation).toBe(false)
    } finally {
      page.server.close()
    }
  })

  it("allows a same-origin microphone on the controlled test policy", async () => {
    const page = await listen("camera=(), microphone=(self), geolocation=()")
    try {
      const result = await chromeProbe(page.url)
      expect(result.allowed).toBe(true)
      expect(result.joined).toBe(true)
      expect(result.error).toBe("")
      expect(result.camera).toBe(false)
      expect(result.geolocation).toBe(false)
    } finally {
      page.server.close()
    }
  })
})
