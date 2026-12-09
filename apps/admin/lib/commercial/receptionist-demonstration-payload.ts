const arrangedForPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/

export function demonstrationCommandPayload(input: {
  operation: "arrange" | "complete" | "request_approval"
  locationId: string
  configurationVersion: number
  demonstrationVersion: number
  arrangedFor?: unknown
  staffNote?: unknown
}): Record<string, unknown> | null {
  const payload: Record<string, unknown> = {
    operation: input.operation,
    locationId: input.locationId,
    configurationVersion: input.configurationVersion,
    demonstrationVersion: input.demonstrationVersion,
  }
  if (input.operation === "arrange" && (input.arrangedFor === null || input.arrangedFor === "")) {
    payload.arrangedFor = null
  } else if (input.arrangedFor !== undefined && input.arrangedFor !== null && input.arrangedFor !== "") {
    if (typeof input.arrangedFor !== "string" || !arrangedForPattern.test(input.arrangedFor) || Number.isNaN(Date.parse(input.arrangedFor))) return null
    payload.arrangedFor = input.arrangedFor
  }
  if (input.staffNote !== undefined && input.staffNote !== null && input.staffNote !== "") {
    if (typeof input.staffNote !== "string") return null
    const note = input.staffNote.trim()
    if (note.length > 500) return null
    if (note.length > 0) payload.staffNote = note
  }
  return payload
}
