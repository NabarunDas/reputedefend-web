import { notFound } from "next/navigation"
import type { ReactNode } from "react"

export default function SyntheticPreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound()
  return <div className="synthetic-preview">
    <p className="notice" role="status">Synthetic fixture. Names, amounts and statuses on this preview are not live records.</p>
    {children}
  </div>
}
