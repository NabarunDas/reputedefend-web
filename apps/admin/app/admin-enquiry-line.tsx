"use client"

import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react"

export type EnquiryLine = "telloya" | "recovery" | "guard"

type EnquiryLineContextValue = {
  line: EnquiryLine | null
  setLine: (line: EnquiryLine | null) => void
}

const EnquiryLineContext = createContext<EnquiryLineContextValue>({
  line: null,
  setLine: () => {},
})

export function EnquiryLineProvider({
  children,
  initial = null,
}: {
  children: ReactNode
  initial?: EnquiryLine | null
}) {
  const [line, setLine] = useState<EnquiryLine | null>(initial)
  const value = useMemo(() => ({ line, setLine }), [line])
  return <EnquiryLineContext.Provider value={value}>{children}</EnquiryLineContext.Provider>
}

export function useEnquiryLine(): EnquiryLine | null {
  return useContext(EnquiryLineContext).line
}

/** Records the business line of the open enquiry so the sidebar is not inferred from `/enquiries`. */
export function SetEnquiryLine({ line }: { line: EnquiryLine }) {
  const { setLine } = useContext(EnquiryLineContext)
  useLayoutEffect(() => {
    setLine(line)
    return () => setLine(null)
  }, [line, setLine])
  return null
}
