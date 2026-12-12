const E164 = /^\+[1-9][0-9]{7,14}$/

export type PreparationLineType = "landline" | "mobile" | "voip"

export type PreparationFields = {
  carrierName?: unknown
  customerTelephone?: unknown
  lineType?: unknown
  activationText?: unknown
  restorationText?: unknown
  providerConfirmed?: unknown
  restorationConfirmed?: unknown
  allocatedNumber?: string | null
}

export const preparationMessages = {
  carrierName: "Enter the customer's telephone provider.",
  carrierNameLength: "Use the provider name in 80 characters or fewer.",
  carrierNameShort: "Enter the provider name, such as EE or BT.",
  carrierNamePlatform: "That name is the answering platform, not the customer's telephone provider.",
  customerTelephone: "Enter the customer's business number, including the country code.",
  customerTelephoneFormat: "Use the business number in international form, such as +441242555010.",
  customerTelephoneDistinct: "The business number must be different from the answering number.",
  lineType: "Choose landline, mobile, or business telephone system.",
  activationText: "Describe how the customer turns forwarding on.",
  activationTextLength: "Shorten the forwarding steps to 1000 characters or fewer.",
  activationTextPreliminary: "This still says not to enable forwarding. Write the steps that turn forwarding on.",
  restorationText: "Describe how the customer turns forwarding off and restores the previous setting.",
  restorationTextLength: "Shorten the restoration steps to 1000 characters or fewer.",
  restorationTextPreliminary: "The restoration still says not to enable forwarding. Write how the customer turns forwarding off.",
  instructionLength: "Shorten the forwarding and restoration steps so the saved instruction stays within 2000 characters.",
  providerConfirmed: "Confirm that this name is the customer's telephone provider.",
  restorationConfirmed: "Confirm that these steps restore the previous setting.",
  planUnconfirmed: "This provider is assistance or draft only until the plan is confirmed for this account. Save a draft, or name a confirmed provider. Nothing was released, and forwarding is not verified.",
  draftConflict: "This draft was saved somewhere else. Reload it before saving again. Nothing was released, and forwarding is not verified.",
} as const

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function presentLineType(value: unknown): value is PreparationLineType {
  return value === "landline" || value === "mobile" || value === "voip"
}

export function connectionInstruction(activation: string, restoration: string, allocatedNumber: string): string {
  return `${activation}\n\n${restoration}\n\nForward unanswered calls to ${allocatedNumber}.`
}

export function preparationFieldErrors(input: PreparationFields, mode: "record" | "draft"): Record<string, string> {
  const errors: Record<string, string> = {}
  const carrier = text(input.carrierName)
  const telephone = text(input.customerTelephone)
  const activation = text(input.activationText)
  const restoration = text(input.restorationText)
  const allocated = typeof input.allocatedNumber === "string" ? input.allocatedNumber : ""
  const required = mode === "record"

  if (!carrier) {
    if (required) errors.carrierName = preparationMessages.carrierName
  } else if (carrier.length < 2) {
    errors.carrierName = preparationMessages.carrierNameShort
  } else if (carrier.length > 80) {
    errors.carrierName = preparationMessages.carrierNameLength
  } else if (/^twilio$/i.test(carrier)) {
    errors.carrierName = preparationMessages.carrierNamePlatform
  }

  if (!telephone) {
    if (required) errors.customerTelephone = preparationMessages.customerTelephone
  } else if (!E164.test(telephone)) {
    errors.customerTelephone = preparationMessages.customerTelephoneFormat
  } else if (allocated && telephone === allocated) {
    errors.customerTelephone = preparationMessages.customerTelephoneDistinct
  }

  if (!presentLineType(input.lineType)) {
    if (required || (typeof input.lineType === "string" && input.lineType !== "")) {
      errors.lineType = preparationMessages.lineType
    }
  }

  if (!activation) {
    if (required) errors.activationText = preparationMessages.activationText
  } else if (activation.length > 1000) {
    errors.activationText = preparationMessages.activationTextLength
  } else if (required && /do not enable/i.test(activation)) {
    errors.activationText = preparationMessages.activationTextPreliminary
  }

  if (!restoration) {
    if (required) errors.restorationText = preparationMessages.restorationText
  } else if (restoration.length > 1000) {
    errors.restorationText = preparationMessages.restorationTextLength
  } else if (required && /do not enable/i.test(restoration)) {
    errors.restorationText = preparationMessages.restorationTextPreliminary
  }

  if (required && !errors.activationText && !errors.restorationText && activation && restoration && allocated) {
    if (connectionInstruction(activation, restoration, allocated).length > 2000) {
      errors.activationText = preparationMessages.instructionLength
    }
  }

  if (required && input.providerConfirmed !== true) errors.providerConfirmed = preparationMessages.providerConfirmed
  if (required && input.restorationConfirmed !== true) errors.restorationConfirmed = preparationMessages.restorationConfirmed
  return errors
}
