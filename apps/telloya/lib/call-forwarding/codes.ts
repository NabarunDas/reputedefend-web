import {
  TELLOYA_NUMBER_PLACEHOLDER,
  VODAFONE_NATIONAL_PLACEHOLDER,
  type ForwardingAction,
  type ForwardingKind,
} from "./types"

const titles: Record<ForwardingKind, string> = {
  unanswered: "Unanswered-call forwarding",
  busy: "Busy-call forwarding",
  unreachable: "Unreachable-call forwarding",
  all: "All-call forwarding",
}

const summaries: Record<ForwardingKind, string> = {
  unanswered:
    "Conditional. The phone rings first. If nobody answers, the call can move to Telloya. This is the method Telloya asks customers to use when the provider supports it.",
  busy:
    "Conditional. Calls move only while the line is already engaged. Use this together with unanswered forwarding only when Telloya has agreed that combination.",
  unreachable:
    "Conditional. Calls move when the handset is off, has no signal, or cannot be reached. Do not treat this as a substitute for unanswered forwarding.",
  all: "Unconditional. Every incoming call is sent on immediately. Your phone will not ring. Telloya does not use this as the standard missed-call setup.",
}

export function gsmActivate(kind: ForwardingKind, destination = TELLOYA_NUMBER_PLACEHOLDER) {
  const code = { unanswered: "61", busy: "67", unreachable: "62", all: "21" }[kind]
  return `**${code}*${destination}#`
}

export function gsmCheck(kind: ForwardingKind) {
  const code = { unanswered: "61", busy: "67", unreachable: "62", all: "21" }[kind]
  return `*#${code}#`
}

export function gsmCancel(kind: ForwardingKind) {
  const code = { unanswered: "61", busy: "67", unreachable: "62", all: "21" }[kind]
  return `##${code}#`
}

export function landlineActivate(kind: Exclude<ForwardingKind, "unreachable">, destination = TELLOYA_NUMBER_PLACEHOLDER) {
  const code = { unanswered: "61", busy: "67", all: "21" }[kind]
  return `*${code}*${destination}#`
}

export function landlineCheck(kind: Exclude<ForwardingKind, "unreachable">) {
  const code = { unanswered: "61", busy: "67", all: "21" }[kind]
  return `*#${code}#`
}

export function landlineCancel(kind: Exclude<ForwardingKind, "unreachable">) {
  const code = { unanswered: "61", busy: "67", all: "21" }[kind]
  return `#${code}#`
}

export function vodafonePlus44Activate(kind: ForwardingKind) {
  const code = { unanswered: "61", busy: "67", unreachable: "62", all: "21" }[kind]
  return `**${code}*+44${VODAFONE_NATIONAL_PLACEHOLDER}#`
}

type ActionOverrides = Partial<Pick<ForwardingAction, "activate" | "check" | "cancel" | "confirmationRequired" | "appliesTo" | "notes">>

export function forwardingAction(kind: ForwardingKind, overrides: ActionOverrides = {}): ForwardingAction {
  return {
    kind,
    title: titles[kind],
    summary: summaries[kind],
    activate: gsmActivate(kind),
    check: gsmCheck(kind),
    cancel: gsmCancel(kind),
    confirmationRequired: false,
    appliesTo: null,
    notes: "",
    ...overrides,
  }
}

export function unpublishedAction(kind: ForwardingKind, notes: string): ForwardingAction {
  return forwardingAction(kind, {
    activate: null,
    check: null,
    cancel: null,
    confirmationRequired: true,
    notes,
  })
}

export function gsmActionSet(notes: Partial<Record<ForwardingKind, string>> = {}, extra: Partial<Record<ForwardingKind, ActionOverrides>> = {}): ForwardingAction[] {
  return (["unanswered", "busy", "unreachable", "all"] as const).map((kind) =>
    forwardingAction(kind, {
      notes: notes[kind] ?? defaultGsmNote(kind),
      ...extra[kind],
    }),
  )
}

function defaultGsmNote(kind: ForwardingKind) {
  if (kind === "all") {
    return "This sends every call away from the handset. Do not use it for Telloya's missed-call setup."
  }
  if (kind === "unanswered") {
    return "Replace YOUR TELLOYA NUMBER with the number Telloya allocates to you. Dial the code from the line you want to divert. Do not tap a tel: link."
  }
  return "Only add this condition if Telloya has asked for it. Replace YOUR TELLOYA NUMBER before you dial."
}

export const CANCEL_ALL_GSM = "##002#"
