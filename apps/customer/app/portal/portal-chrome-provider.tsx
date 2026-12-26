"use client"

import { createContext, useCallback, useContext, useState, type ReactNode } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import { parseProductContext, type PortalProductContext } from "@/lib/portal/product-context"
import {
  chromeDecisionKey,
  chromeRequestedProduct,
  mergePortalChromeDecision,
  recoveryWorkspaceChrome,
  telloyaWorkspaceChrome,
  type PortalChromeDecision,
} from "@/lib/portal/chrome-presentation"

const EMPTY: PortalChromeDecision = {
  pathname: "",
  requestedProduct: null,
  telloyaResolved: false,
  telloyaEntitled: false,
  phase: "unknown",
  setupReferences: [],
  dashboardPreview: false,
}

const MemoryContext = createContext<PortalChromeDecision>(EMPTY)
const AdoptContext = createContext<(decision: PortalChromeDecision) => void>(() => {})

/**
 * Remembers a verified Telloya phase for this mounted document.
 * Opening Recovery does not clear it. A resolved denial does.
 */
export function PortalChromeProvider({ decision, children }: { decision: PortalChromeDecision; children: ReactNode }) {
  const [memory, setMemory] = useState(decision)
  const decisionKey = chromeDecisionKey(decision)
  const [seenKey, setSeenKey] = useState(decisionKey)
  if (decisionKey !== seenKey) {
    setSeenKey(decisionKey)
    setMemory(current => mergePortalChromeDecision(current, decision))
  }
  const adopt = useCallback((next: PortalChromeDecision) => {
    setMemory(current => mergePortalChromeDecision(current, next))
  }, [])
  return (
    <MemoryContext.Provider value={memory}>
      <AdoptContext.Provider value={adopt}>{children}</AdoptContext.Provider>
    </MemoryContext.Provider>
  )
}

export function usePortalChromeMemory() {
  return useContext(MemoryContext)
}

export function useAdoptPortalChrome() {
  return useContext(AdoptContext)
}

export function useTelloyaWorkspaceChrome(initial: {
  pathname: string | null
  product: PortalProductContext | null
  entitled: boolean
}) {
  const path = usePathname() ?? initial.pathname
  const search = useSearchParams()
  const memory = usePortalChromeMemory()
  const explicit = search.has("product")
  const queryProduct = parseProductContext(search.get("product"))
  const snapshotPathname = memory.pathname || initial.pathname
  const snapshotProduct = memory.pathname ? memory.requestedProduct : initial.product
  const product = chromeRequestedProduct({
    pathname: path,
    explicitQuery: explicit,
    queryProduct,
    snapshotProduct,
    snapshotPathname,
  })
  const resolvedHere = memory.telloyaResolved
    && memory.pathname === path
    && memory.requestedProduct === (explicit ? queryProduct : snapshotProduct)
  const entitled = resolvedHere
    ? memory.telloyaEntitled
    : memory.telloyaEntitled || (path === initial.pathname && initial.entitled && !memory.telloyaResolved)
  const telloya = telloyaWorkspaceChrome(path, product, entitled)
  return {
    pathname: path,
    telloya,
    recovery: !telloya && recoveryWorkspaceChrome(path, product),
  }
}
