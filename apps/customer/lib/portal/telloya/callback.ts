/** E.164-ish or UK national digits after stripping spaces/dashes/parens. */
const CALLBACK_DIGITS = /^\+?[0-9]{7,15}$/

/** Safe tel: target from a previously validated callback number. */
export function telloyaCallbackHref(callbackNumber: string | null | undefined): string | null {
  if (!callbackNumber) return null
  const digits = callbackNumber.replace(/[\s()-]/g, "")
  if (!CALLBACK_DIGITS.test(digits)) return null
  return `tel:${digits}`
}
