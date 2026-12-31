"use client"

import { useSyncExternalStore } from "react"

function subscribe(onStoreChange: () => void) {
  window.addEventListener("online", onStoreChange)
  window.addEventListener("offline", onStoreChange)
  return () => {
    window.removeEventListener("online", onStoreChange)
    window.removeEventListener("offline", onStoreChange)
  }
}

function getSnapshot() {
  return navigator.onLine
}

function getServerSnapshot() {
  return true
}

/**
 * Advisory browser online/offline hint for interactive forms and tasks.
 * It is not proof the server is reachable. Failed requests keep their own copy.
 */
export function ConnectivityNotice() {
  const online = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  return (
    <p
      className={online ? "connectivity-notice is-clear" : "connectivity-notice"}
      role={online ? undefined : "status"}
      aria-live="polite"
      aria-hidden={online ? true : undefined}
    >
      {online ? null : "You’re offline. Check your connection and try again."}
    </p>
  )
}
