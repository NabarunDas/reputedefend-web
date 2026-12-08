export type ControlledCallFault = "csp" | "signalling" | "ice" | "microphone"

const tokenLike = /bearer\s+\S+|access[_-]?token|join-token|credential/i

export function classifyControlledCallFault(error: Error, observed: { contentSecurityBlocked: boolean; iceFailed: boolean }): ControlledCallFault | null {
  if (observed.contentSecurityBlocked || /content security policy/i.test(error.message)) return "csp"
  if (error.name === "NotAllowedError" || /notallowed|permission denied|microphone|getusermedia/i.test(`${error.name} ${error.message}`)) return "microphone"
  if (observed.iceFailed || /ice negotiation|ice connection|connectionstate failed/i.test(error.message)) return "ice"
  if (/gateway whip post failed|failed to fetch|networkerror|load failed|network request failed|gateway transport closed/i.test(`${error.name} ${error.message}`)) return "signalling"
  return null
}

export function controlledCallFaultMessage(fault: ControlledCallFault): string {
  if (fault === "csp") {
    return "The browser security policy blocked the audio signalling connection. Reload this setup page, then check the test status before starting another call. Another call was not started."
  }
  if (fault === "microphone") {
    return "The microphone was not available, so the browser could not join the controlled web call. Check the test status before starting another one."
  }
  if (fault === "ice") {
    return "The browser reached the provider, but the audio path did not connect. Check the test status before starting another call. Another call was not started."
  }
  return "The browser could not complete audio signalling with the provider. Check the test status before starting another call. Another call was not started."
}

/** Staff-facing text. Provider response bodies and connection tokens stay out of it. */
export function staffControlledCallMessage(error: Error, observed: { contentSecurityBlocked: boolean; iceFailed: boolean }): string {
  const fault = classifyControlledCallFault(error, observed)
  if (fault) return controlledCallFaultMessage(fault)
  if (/provider charge|reconciliation|Do not start another|already recorded|was not opened|not ready|time limit|telephone route|still open|not yet complete|investigation|already in progress|still reports/i.test(error.message) && !tokenLike.test(error.message)) {
    return error.message
  }
  return "The browser could not keep the audio connection. Another call was not started."
}

export function connectionFaultLabel(fault: ControlledCallFault | null, phase: string): string | null {
  if (fault === "csp") return "Blocked by security policy"
  if (fault === "signalling") return "Signalling failed"
  if (fault === "ice") return "Audio path failed"
  if (fault === "microphone") return "Microphone unavailable"
  if (phase === "error") return "Did not join"
  return null
}
