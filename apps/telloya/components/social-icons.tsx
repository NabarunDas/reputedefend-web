import type { ReactNode } from "react"
import type { SocialPlatformId } from "@/lib/social-profiles"

function IconFrame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

export function SocialPlatformIcon({ id }: { id: SocialPlatformId }) {
  switch (id) {
    case "youtube":
      return (
        <IconFrame>
          <path
            fill="currentColor"
            d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.5 31.5 0 0 0 0 12a31.5 31.5 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.5 31.5 0 0 0 24 12a31.5 31.5 0 0 0-.5-5.8zM9.6 15.6V8.4L16 12z"
          />
        </IconFrame>
      )
    case "facebook":
      return (
        <IconFrame>
          <path
            fill="currentColor"
            d="M14.5 8.5V6.7c0-.7.5-1.2 1.2-1.2h1.3V3h-2.3C12.4 3 11 4.5 11 6.8v1.7H9v2.6h2V21h3.5v-9.9h2.3l.4-2.6z"
          />
        </IconFrame>
      )
    case "instagram":
      return (
        <IconFrame>
          <path
            fill="currentColor"
            d="M12 7.2A4.8 4.8 0 1 0 16.8 12 4.8 4.8 0 0 0 12 7.2zm0 7.9A3.1 3.1 0 1 1 15.1 12 3.1 3.1 0 0 1 12 15.1zm6.3-8.2a1.1 1.1 0 1 1-1.1-1.1 1.1 1.1 0 0 1 1.1 1.1zM12 4.5c1.6 0 1.8 0 2.5.1a4.3 4.3 0 0 1 2.8 1.1 4.3 4.3 0 0 1 1.1 2.8c0 .7.1.9.1 2.5s0 1.8-.1 2.5a4.3 4.3 0 0 1-1.1 2.8 4.3 4.3 0 0 1-2.8 1.1c-.7 0-.9.1-2.5.1s-1.8 0-2.5-.1a4.3 4.3 0 0 1-2.8-1.1 4.3 4.3 0 0 1-1.1-2.8c0-.7-.1-.9-.1-2.5s0-1.8.1-2.5a4.3 4.3 0 0 1 1.1-2.8 4.3 4.3 0 0 1 2.8-1.1c.7 0 .9-.1 2.5-.1M12 3c-1.7 0-1.9 0-2.6.1A5.8 5.8 0 0 0 5.6 5.6 5.8 5.8 0 0 0 3.1 9.4C3 10.1 3 10.3 3 12s0 1.9.1 2.6a5.8 5.8 0 0 0 2.5 3.8 5.8 5.8 0 0 0 3.8 2.5c.7.1.9.1 2.6.1s1.9 0 2.6-.1a5.8 5.8 0 0 0 3.8-2.5 5.8 5.8 0 0 0 2.5-3.8c.1-.7.1-.9.1-2.6s0-1.9-.1-2.6a5.8 5.8 0 0 0-2.5-3.8A5.8 5.8 0 0 0 14.6 3.1C13.9 3 13.7 3 12 3z"
          />
        </IconFrame>
      )
    case "linkedin":
      return (
        <IconFrame>
          <path
            fill="currentColor"
            d="M4.5 9.3H1.7V21h2.8zM3.1 3A1.6 1.6 0 1 0 4.7 4.6 1.6 1.6 0 0 0 3.1 3zM21 21h-2.8v-5.7c0-1.4 0-3.1-1.9-3.1s-2.2 1.5-2.2 3v5.8H11.3V9.3h2.7v1.6h.1a3 3 0 0 1 2.7-1.5c2.8 0 3.4 1.9 3.4 4.3z"
          />
        </IconFrame>
      )
    case "x":
      return (
        <IconFrame>
          <path
            fill="currentColor"
            d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.727-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"
          />
        </IconFrame>
      )
  }
}
