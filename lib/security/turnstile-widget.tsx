"use client"

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react"
import {
  TURNSTILE_CHALLENGE_WAIT_MS,
  TURNSTILE_SCRIPT_LOAD_TIMEOUT_MS,
  TURNSTILE_SCRIPT_RETRY_LIMIT,
  TURNSTILE_SCRIPT_SRC,
  TURNSTILE_USER_MESSAGE,
  type TurnstileAction,
} from "./turnstile-public"

export type TurnstileFieldHandle = {
  waitForToken: () => Promise<string>
  reset: () => void
}

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string
  reset: (widgetId?: string) => void
  remove: (widgetId: string) => void
  execute: (widgetId: string) => void
  getResponse: (widgetId: string) => string | undefined
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null

function removeTurnstileScript() {
  document.querySelectorAll(`script[src="${TURNSTILE_SCRIPT_SRC}"]`).forEach(node => node.remove())
}

function loadTurnstileOnce(): Promise<TurnstileApi> {
  if (typeof window === "undefined") return Promise.reject(new Error("browser"))
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_SRC}"]`)
    const script = existing ?? document.createElement("script")
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      script.removeEventListener("load", onReady)
      script.removeEventListener("error", onError)
      if (error) reject(error)
      else if (window.turnstile) resolve(window.turnstile)
      else reject(new Error("unavailable"))
    }
    const onReady = () => finish()
    const onError = () => finish(new Error("blocked"))
    const timer = window.setTimeout(() => finish(new Error("timeout")), TURNSTILE_SCRIPT_LOAD_TIMEOUT_MS)
    script.addEventListener("load", onReady)
    script.addEventListener("error", onError)
    if (!existing) {
      script.src = TURNSTILE_SCRIPT_SRC
      script.async = true
      script.defer = true
      document.head.append(script)
    } else if (window.turnstile) {
      finish()
    }
  })
  return scriptPromise.catch(error => {
    scriptPromise = null
    removeTurnstileScript()
    throw error
  })
}

async function loadTurnstile(): Promise<TurnstileApi> {
  let lastError: unknown = new Error("unavailable")
  for (let attempt = 0; attempt <= TURNSTILE_SCRIPT_RETRY_LIMIT; attempt += 1) {
    try {
      return await loadTurnstileOnce()
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

/** Test isolation. Not used by production pages. */
export function resetTurnstileLoader() {
  scriptPromise = null
}

type Waiter = {
  resolve: (token: string) => void
  timer: number
}

export const TurnstileField = forwardRef<TurnstileFieldHandle, {
  siteKey: string
  action: TurnstileAction
  theme?: "light" | "dark" | "auto"
  className?: string
}>(function TurnstileField({ siteKey, action, theme = "auto", className }, ref) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const apiRef = useRef<TurnstileApi | null>(null)
  const generation = useRef(0)
  const waiters = useRef<Waiter[]>([])
  const pendingExecute = useRef(false)
  const mounting = useRef<Promise<void> | null>(null)
  const [status, setStatus] = useState("")
  const statusId = useId()

  const settleWaiters = useCallback((token: string, message: string) => {
    const pending = waiters.current
    waiters.current = []
    pendingExecute.current = false
    for (const waiter of pending) {
      window.clearTimeout(waiter.timer)
      waiter.resolve(token)
    }
    setStatus(token ? "" : message)
  }, [])

  const cancelWaiters = useCallback((message: string) => {
    settleWaiters("", message)
  }, [settleWaiters])

  const executeChallenge = useCallback(() => {
    const api = apiRef.current
    const id = widgetId.current
    if (!api || !id) {
      pendingExecute.current = true
      return
    }
    pendingExecute.current = false
    try {
      const stale = api.getResponse(id)?.trim() ?? ""
      if (stale) api.reset(id)
      api.execute(id)
    } catch {
      cancelWaiters(TURNSTILE_USER_MESSAGE.retry)
    }
  }, [cancelWaiters])

  const reset = useCallback(() => {
    cancelWaiters("")
    const api = apiRef.current
    if (api && widgetId.current) {
      try { api.reset(widgetId.current) } catch { /* A missing widget is treated as needing a new token. */ }
    }
  }, [cancelWaiters])

  const mountWidget = useCallback(() => {
    if (widgetId.current) {
      if (pendingExecute.current) executeChallenge()
      return mounting.current ?? Promise.resolve()
    }
    if (mounting.current) return mounting.current
    const gen = generation.current
    mounting.current = loadTurnstile().then(api => {
      if (gen !== generation.current || !containerRef.current || widgetId.current) return
      apiRef.current = api
      widgetId.current = api.render(containerRef.current, {
        sitekey: siteKey,
        action,
        theme,
        appearance: "interaction-only",
        execution: "execute",
        size: "flexible",
        retry: "auto",
        callback: (token: string) => {
          if (gen !== generation.current) return
          settleWaiters(typeof token === "string" ? token.trim() : "", TURNSTILE_USER_MESSAGE.retry)
        },
        "expired-callback": () => {
          if (gen !== generation.current) return
          cancelWaiters(TURNSTILE_USER_MESSAGE.expired)
        },
        "error-callback": () => {
          if (gen !== generation.current) return
          cancelWaiters(TURNSTILE_USER_MESSAGE.retry)
        },
        "timeout-callback": () => {
          if (gen !== generation.current) return
          cancelWaiters(TURNSTILE_USER_MESSAGE.unavailable)
        },
      })
      if (pendingExecute.current) executeChallenge()
    }).catch(() => {
      if (gen !== generation.current) return
      cancelWaiters(TURNSTILE_USER_MESSAGE.unavailable)
    }).finally(() => {
      mounting.current = null
    })
    return mounting.current
  }, [action, cancelWaiters, executeChallenge, settleWaiters, siteKey, theme])

  useImperativeHandle(ref, () => ({
    waitForToken: () => {
      setStatus(TURNSTILE_USER_MESSAGE.checking)
      return new Promise<string>(resolve => {
        const waiter: Waiter = {
          resolve,
          timer: window.setTimeout(() => {
            waiters.current = waiters.current.filter(item => item !== waiter)
            if (waiters.current.length === 0) pendingExecute.current = false
            setStatus(TURNSTILE_USER_MESSAGE.unavailable)
            resolve("")
          }, TURNSTILE_CHALLENGE_WAIT_MS),
        }
        waiters.current.push(waiter)
        if (waiters.current.length === 1) {
          pendingExecute.current = true
          if (apiRef.current && widgetId.current) executeChallenge()
          else void mountWidget()
        }
      })
    },
    reset,
  }), [executeChallenge, mountWidget, reset])

  useEffect(() => {
    if (!containerRef.current || !siteKey) return
    generation.current += 1
    void mountWidget()
    return () => {
      generation.current += 1
      mounting.current = null
      cancelWaiters("")
      const api = apiRef.current
      if (api && widgetId.current) {
        try { api.remove(widgetId.current) } catch { /* Widget already gone. */ }
      }
      widgetId.current = null
      apiRef.current = null
    }
  }, [cancelWaiters, mountWidget, siteKey])

  return (
    <div className={className}>
      <div ref={containerRef} data-turnstile="" aria-describedby={statusId} />
      <p id={statusId} role="status" aria-live="polite">{status}</p>
    </div>
  )
})
