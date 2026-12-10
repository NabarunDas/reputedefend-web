"use client"

import { useLayoutEffect } from "react"
import { chromeDecisionKey, type PortalChromeDecision } from "@/lib/portal/chrome-presentation"
import { useAdoptPortalChrome } from "./portal-chrome-provider"

/**
 * Applies the decision for the page being navigated to.
 * The portal layout stays mounted, so its original decision prop does not
 * change. This runs before paint and does not remount the shell.
 */
export function PortalChromeSync({ decision }: { decision: PortalChromeDecision }) {
  const adopt = useAdoptPortalChrome()
  const key = chromeDecisionKey(decision)
  useLayoutEffect(() => {
    adopt(decision)
  }, [adopt, decision, key])
  return null
}
