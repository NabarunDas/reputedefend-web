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

function loadTurnstile(): Promise<TurnstileApi> {
  if (typeof window === "undefined") return Promise.reject(new Error("browser"))
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_SRC}"]`)
    const script = existing ?? document.createElement("script")
    const onReady = () => {
      if (window.turnstile) resolve(window.turnstile)
      else reject(new Error("unavailable"))
    }
    script.addEventListener("load", onReady, { once: true })
    script.addEventListener("error", () => reject(new Error("blocked")), { once: true })
    if (!existing) {
      script.src = TURNSTILE_SCRIPT_SRC
      script.async = true
      script.defer = true
      document.head.append(script)
    } else if (window.turnstile) {
      resolve(window.turnstile)
    }
  })
  return scriptPromise.catch(error => {
    scriptPromise = null
    throw error
  })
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
  const tokenRef = useRef("")
  const waiters = useRef<Array<(token: string) => void>>([])
  const [status, setStatus] = useState("")
  const statusId = useId()

  const release = useCallback((token: string) => {
    tokenRef.current = token
    const pending = waiters.current
    waiters.current = []
    for (const waiter of pending) waiter(token)
  }, [])

  const reset = useCallback(() => {
    tokenRef.current = ""
    const api = apiRef.current
    if (api && widgetId.current) {
      try { api.reset(widgetId.current) } catch { /* A missing widget is treated as needing a new token. */ }
    }
  }, [])

  useImperativeHandle(ref, () => ({
    waitForToken: () => {
      if (tokenRef.current) return Promise.resolve(tokenRef.current)
      const api = apiRef.current
      if (api && widgetId.current) {
        try {
          const current = api.getResponse(widgetId.current)?.trim() ?? ""
          if (current) {
            tokenRef.current = current
            return Promise.resolve(current)
          }
          api.execute(widgetId.current)
        } catch { /* Fall through to the callback waiter. */ }
      }
      setStatus("Completing the security check.")
      return new Promise<string>(resolve => {
        const timer = window.setTimeout(() => {
          waiters.current = waiters.current.filter(waiter => waiter !== finish)
          setStatus(TURNSTILE_USER_MESSAGE.unavailable)
          resolve("")
        }, 15_000)
        const finish = (token: string) => {
          window.clearTimeout(timer)
          setStatus(token ? "" : TURNSTILE_USER_MESSAGE.retry)
          resolve(token)
        }
        waiters.current.push(finish)
      })
    },
    reset,
  }), [reset])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !siteKey) return
    let cancelled = false
    void loadTurnstile().then(api => {
      if (cancelled || !containerRef.current) return
      apiRef.current = api
      widgetId.current = api.render(containerRef.current, {
        sitekey: siteKey,
        action,
        theme,
        appearance: "interaction-only",
        execution: "execute",
        size: "flexible",
        callback: (token: string) => {
          setStatus("")
          release(typeof token === "string" ? token.trim() : "")
        },
        "expired-callback": () => {
          tokenRef.current = ""
          setStatus(TURNSTILE_USER_MESSAGE.expired)
        },
        "error-callback": () => {
          tokenRef.current = ""
          setStatus(TURNSTILE_USER_MESSAGE.retry)
        },
        "timeout-callback": () => {
          tokenRef.current = ""
          setStatus(TURNSTILE_USER_MESSAGE.unavailable)
        },
      })
    }).catch(() => {
      if (!cancelled) setStatus(TURNSTILE_USER_MESSAGE.unavailable)
    })
    return () => {
      cancelled = true
      const api = apiRef.current
      if (api && widgetId.current) {
        try { api.remove(widgetId.current) } catch { /* Widget already gone. */ }
      }
      widgetId.current = null
      apiRef.current = null
      tokenRef.current = ""
    }
  }, [action, release, siteKey, theme])

  return (
    <div className={className}>
      <div ref={containerRef} data-turnstile="" />
      <p id={statusId} role="status" aria-live="polite">{status}</p>
    </div>
  )
})
