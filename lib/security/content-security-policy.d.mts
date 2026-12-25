export const telloyaStreamFrameOrigin: "https://customer-k6b36ti9xjcfwdlg.cloudflarestream.com"
export const turnstileChallengeOrigin: "https://challenges.cloudflare.com"

export function marketingContentSecurityPolicy(options?: { frameSrc?: string; turnstile?: boolean }): string
export function privateAppContentSecurityPolicy(): string
export function adminContentSecurityPolicy(): string
export const retellSignallingOrigin: "https://api.retellai.com"
export function controlledTestContentSecurityPolicy(): string
