export type MicrophonePreflight = "ready" | "policy" | "denied" | "missing"

type PolicyDocument = Document & {
  permissionsPolicy?: { allowsFeature: (feature: string) => boolean }
  featurePolicy?: { allowsFeature: (feature: string) => boolean }
}

/** A document loaded under microphone=() stays blocked across client-side navigation. */
export function documentAllowsMicrophone(doc: PolicyDocument = document): boolean {
  const policy = doc.permissionsPolicy ?? doc.featurePolicy
  if (!policy || typeof policy.allowsFeature !== "function") return true
  return policy.allowsFeature("microphone")
}

export async function prepareControlledCallMicrophone(): Promise<MicrophonePreflight> {
  if (!documentAllowsMicrophone()) return "policy"
  if (!navigator.mediaDevices?.getUserMedia) return "missing"
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    for (const track of stream.getTracks()) track.stop()
    return "ready"
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ""
    if (name === "NotFoundError" || name === "NotReadableError" || name === "OverconstrainedError") return "missing"
    return "denied"
  }
}

export function microphonePreflightMessage(result: Exclude<MicrophonePreflight, "ready">): string {
  if (result === "policy") {
    return "This page was opened from another Admin screen, so the browser is still blocking the microphone. Reload this setup page, allow the microphone for this site, then start the test. No provider call was opened."
  }
  if (result === "missing") {
    return "This browser cannot find a microphone. Connect one, then start the test. No provider call was opened."
  }
  return "The microphone is blocked for this site. In the browser site settings, allow the microphone for this Admin page, then start the test again. No provider call was opened."
}

export function reloadForMicrophonePolicy() {
  window.location.assign(window.location.href)
}
