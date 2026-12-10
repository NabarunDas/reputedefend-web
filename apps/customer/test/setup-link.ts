import React from "react"
import { vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string
    children?: React.ReactNode
    prefetch?: boolean
  }) => React.createElement("a", { ...props, href: typeof href === "string" ? href : "" }, children),
}))
