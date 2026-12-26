import type { CustomerDashboard } from "@/lib/portal/cases/parse"
import { commercialOfferReadEnabled, commercialSetupHandoverReadEnabled } from "@/lib/portal/onboarding/flag"
import type { OnboardingRead, OnboardingRequestView } from "@/lib/portal/onboarding/types"
import { telloyaWorkspaceEnabled } from "@/lib/portal/telloya/flag"
import { telloyaDevTestingNotice } from "@/lib/portal/telloya/lane"
import { SETUP_CONTACT_SUPPORT_HREF } from "@/lib/portal/onboarding/setup-centre"
import { telloyaJourneyHref } from "@/lib/portal/product-context"
import { discoverAction, requestAccessAction } from "./enquiry"

/**
 * My Products launcher.
 *
 * ProfileRelaunch is the company. Recovery & Review Support, Relaunch Guard
 * and Telloya are three services under that brand. A case is not a subscription.
 * Signing in does not start a subscription. Those rules stay in the presenter
 * and out of the customer-facing sentences. A failed authoritative read stays
 * unavailable and is not treated as unpurchased. A Guard query that succeeds
 * is not coverage and does not open a dashboard. Telloya open_workspace appears
 * only when CUSTOMER_TELLOYA_WORKSPACE_ENABLED is exactly true and a location
 * is commercially active, pilot, or suspended after activation — never for
 * setup, payment, or prospect. Suspended services stay on the dashboard.
 * Cancelled services open the account, not setup.
 *
 * Action priority is structured by `kind`, never by parsing display labels.
 * Eligible offer review outranks progress and discovery actions.
 */

export type ProductKey = "recovery" | "guard" | "telloya"

export type ProductGroup = "yours" | "explore" | "unconfirmed"

export type ProductPresentationStatus = "open" | "exploring" | "unavailable"

export type ProductActionKind =
  | "review_offer"
  | "complete_payment"
  | "view_accepted_offer"
  | "track_progress"
  | "open_workspace"
  | "view_account"
  | "view_setup"
  | "enquire"
  | "discover"

export type ProductAction = {
  label: string
  href: string
  kind: ProductActionKind
}

export type ProductCard = {
  key: ProductKey
  name: string
  description: string
  mark: ProductKey
  group: ProductGroup
  status: ProductPresentationStatus
  /** Customer phrase. Absent when no authoritative commercial state is shown. */
  statusLabel?: string
  context: string | null
  actions: readonly ProductAction[]
  attention: string | null
  unavailableReason: string | null
  /**
   * True when an authoritative commercial read confirmed no subscription.
   * Used only so a failed onboarding read can stay unconfirmed instead of
   * exploring; never shown as customer-facing "Not subscribed" copy.
   */
  absenceConfirmed?: boolean
}

export type CommercialStatus =
  | "not_subscribed"
  | "pending"
  | "pilot"
  | "setup"
  | "ready_for_provider"
  | "active"
  | "suspended"
  | "expired"
  | "cancelled"
  | "unavailable"

export type CommercialTelloyaLocation = {
  locationName: string
  status: CommercialStatus
  nextStep: string | null
}

export type CommercialGuardLocation = {
  locationName: string
  status: CommercialStatus
  monitoringRecorded: boolean
  allocation: "preview" | "reserved" | null
  nextStep: string | null
}

export type CommercialBusiness = {
  businessName: string
  telloya: { status: CommercialStatus; locations: CommercialTelloyaLocation[] }
  guard: {
    status: CommercialStatus
    locations: CommercialGuardLocation[]
    includedQuantity?: number
    assignment?: "pending_confirmation" | "recorded"
  }
}

export type CommercialProjection = {
  reads: { telloya: "ok" | "unavailable"; guard: "ok" | "unavailable" }
  businesses: CommercialBusiness[]
}

export type GuardProductLocation = {
  businessName: string
  monitoringActive: boolean
}

export type ProductSources = {
  recovery: { status: "ready"; dashboard: CustomerDashboard } | { status: "unavailable" }
  guard: { status: "ready"; locations: readonly GuardProductLocation[] } | { status: "unavailable" }
  /** Absent when CUSTOMER_PRODUCTS_READ_ENABLED is not exactly true. */
  commercial?: CommercialProjection
  /** Absent when the onboarding read was not attempted. Unavailable is not "no request". */
  onboarding?: OnboardingRead
  /**
   * Structured setup handover. Absent when that read is not enabled.
   * Unavailable is not "unpaid" and is not "paid".
   */
  telloyaServices?: TelloyaServiceRead
}

export type TelloyaServiceRecord = {
  reference: string
  businessName: string
  plan: "Basic" | "Growth" | "Pro" | "Custom" | null
  financialStatus: "awaiting_payment" | "verified" | "unverified"
  operationalStatus: "not_started" | "setup_started" | "awaiting_verification" | "active" | "suspended"
  /** Who can move the current setup step. Absent means the customer can continue. */
  setupOwner?: "customer" | "telloya"
  /** Named DEV test subscription. The server sets this. The browser cannot. */
  devReview?: boolean
}

export type TelloyaServiceRead =
  | { status: "ready"; services: readonly TelloyaServiceRecord[] }
  | { status: "unavailable" }

const PROGRESS_HREF = telloyaJourneyHref("/portal/onboarding")
const SETUP_HREF = "/portal/onboarding/setup"
const WORKSPACE_HREF = "/portal/telloya"
const ACCOUNT_HREF = "/portal/account"
const SUSPENDED_NOTICE = "This service is suspended. Historical calls, enquiries, usage and billing remain available."
const GUARD_PACKAGE_STEP = "Included in your package. Monitoring setup is pending."
const GUARD_ALLOCATION_STEP = "Guard monitoring is not active from this bundle."

const UNAVAILABLE = "We couldn't confirm this service just now. Refresh the page. This does not say whether it has been set up."
const GUARD_UNCONFIRMED = "We couldn't confirm Relaunch Guard just now. This does not say whether it has been set up."
const GUARD_WORKSPACE_UNCONFIRMED = "We couldn't open Relaunch Guard just now. This does not say whether coverage has changed."
const STATUS_UNAVAILABLE = "Status temporarily unavailable"
const GUARD_DETAILS_UNAVAILABLE = "Some extra details are temporarily unavailable. Monitoring already recorded is unchanged."
const TELLOYA_NOT_ACTIVE = "Telloya is not ready to take calls yet."
const STATUS_LABEL: Record<CommercialStatus, string> = {
  not_subscribed: "Not subscribed",
  pending: "Pending",
  pilot: "Pilot",
  setup: "Setup in progress",
  ready_for_provider: "Almost ready",
  active: "Active",
  suspended: "Suspended",
  expired: "Expired",
  cancelled: "Cancelled",
  unavailable: STATUS_UNAVAILABLE,
}

const ACTION_PRIORITY: Record<ProductActionKind, number> = {
  review_offer: 10,
  complete_payment: 15,
  open_workspace: 20,
  view_account: 25,
  view_setup: 30,
  view_accepted_offer: 40,
  track_progress: 50,
  discover: 70,
  enquire: 80,
}

function businessContext(names: readonly string[]): string | null {
  const unique = [...new Set(names.map(name => name.trim()).filter(name => name.length > 0))]
  if (unique.length === 0) return null
  if (unique.length === 1) return unique[0]
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`
  return `${unique[0]} and ${unique.length - 1} other businesses`
}

type CommercialSide = "guard" | "telloya"

function contributingStatuses(businesses: readonly CommercialBusiness[], side: CommercialSide): CommercialStatus[] {
  const statuses: CommercialStatus[] = []
  for (const business of businesses) {
    const product = business[side]
    if (product.locations.length === 0) statuses.push(product.status)
    else for (const location of product.locations) statuses.push(location.status)
  }
  return statuses
}

function placeLabel(businessName: string, locationName: string): string {
  const business = businessName.trim()
  const location = locationName.trim()
  if (!location || location.toLowerCase() === business.toLowerCase()) return business
  return `${business}, ${location}`
}

function detailLines(businesses: readonly CommercialBusiness[], side: CommercialSide): string {
  return businesses.flatMap(business => {
    const product = business[side]
    if (product.locations.length === 0) return [`${business.businessName}: ${STATUS_LABEL[product.status]}`]
    return product.locations.map(location => `${placeLabel(business.businessName, location.locationName)}: ${STATUS_LABEL[location.status]}`)
  }).join(". ")
}

function inCustomerSetup(status: TelloyaServiceRecord["operationalStatus"]): boolean {
  return status === "not_started" || status === "setup_started" || status === "awaiting_verification"
}

function setupCtaLabel(rows: readonly TelloyaServiceRecord[]): string {
  if (rows.every(row => row.operationalStatus === "not_started")) return "Start setup"
  if (rows.every(row => row.setupOwner === "telloya")) return "View setup progress"
  return "Continue setup"
}

function postActivationLabel(label: string | undefined): boolean {
  return label === STATUS_LABEL.active
    || label === STATUS_LABEL.pilot
    || label === STATUS_LABEL.suspended
    || label === STATUS_LABEL.expired
    || label === STATUS_LABEL.cancelled
}

function viewAccount(): ProductAction {
  return { label: "View account", href: ACCOUNT_HREF, kind: "view_account" }
}

function contactSupport(): ProductAction {
  return { label: "Contact support", href: SETUP_CONTACT_SUPPORT_HREF, kind: "enquire" }
}

/** One active place does not speak for the rest. One gap does not cancel a live place. */
function summaryLabel(statuses: readonly CommercialStatus[]): string {
  if (statuses.length === 0) return STATUS_LABEL.not_subscribed
  if (statuses.some(status => status === "unavailable")) return STATUS_UNAVAILABLE
  const distinct = new Set(statuses)
  if (distinct.size === 1) return STATUS_LABEL[statuses[0]]
  if (statuses.includes("active")) return "Partially active"
  return "Status varies by location"
}

function hasCases(dashboard: CustomerDashboard): boolean {
  return dashboard.summary.activeCases + dashboard.summary.previousCases > 0
    || dashboard.attentionCases.length > 0
    || dashboard.recentCases.length > 0
}

function sentence(value: string) {
  return /[.!?]$/.test(value) ? value : `${value}.`
}

function joinParts(parts: readonly (string | null | undefined)[]): string | null {
  const text = parts.filter((part): part is string => !!part && part.length > 0).join(" ")
  return text.length > 0 ? text : null
}

function sortActions(actions: readonly ProductAction[]): ProductAction[] {
  return [...actions].sort((left, right) => {
    const byKind = ACTION_PRIORITY[left.kind] - ACTION_PRIORITY[right.kind]
    if (byKind !== 0) return byKind
    return left.label.localeCompare(right.label)
  })
}

function uniqueActions(actions: readonly ProductAction[]): ProductAction[] {
  const seen = new Set<string>()
  const ordered: ProductAction[] = []
  for (const action of sortActions(actions)) {
    const key = `${action.kind}:${action.href}`
    if (seen.has(key)) continue
    seen.add(key)
    ordered.push(action)
  }
  return ordered
}

function openDashboard(href: "/portal/recovery" | "/portal/guard" | "/portal/telloya"): ProductAction {
  return { label: "Open dashboard", href, kind: "open_workspace" }
}

function exploreActions(key: ProductKey): ProductAction[] {
  if (key === "guard") return []
  const discover = discoverAction[key]
  const enquire = requestAccessAction[key]
  return uniqueActions([
    discover,
    ...(enquire ? [enquire] : []),
  ])
}

function recoveryTile(sources: ProductSources): ProductCard {
  const base = {
    key: "recovery" as const,
    name: "Recovery & Review Support",
    description: "Get expert help restoring and protecting your Google Business Profile.",
    mark: "recovery" as const,
  }
  if (sources.recovery.status !== "ready") {
    return {
      ...base,
      group: "unconfirmed",
      status: "unavailable",
      statusLabel: STATUS_UNAVAILABLE,
      context: null,
      actions: [],
      attention: null,
      unavailableReason: UNAVAILABLE,
    }
  }
  const dashboard = sources.recovery.dashboard
  if (!hasCases(dashboard)) {
    return {
      ...base,
      group: "explore",
      status: "exploring",
      context: null,
      actions: exploreActions("recovery"),
      attention: null,
      unavailableReason: null,
    }
  }
  const rows = [...dashboard.attentionCases, ...dashboard.recentCases]
  const names = businessContext(rows.map(row => row.businessName))
  const attentionCount = dashboard.summary.attentionCases
  const active = dashboard.summary.activeCases > 0 || dashboard.summary.attentionCases > 0
  return {
    ...base,
    group: "yours",
    status: "open",
    statusLabel: active ? "Cases open" : "Previous cases",
    context: names ? sentence(names) : null,
    actions: [openDashboard("/portal/recovery")],
    attention: attentionCount > 0
      ? `${attentionCount} ${attentionCount === 1 ? "case needs" : "cases need"} your attention`
      : null,
    unavailableReason: null,
  }
}

function recordedMonitoring(sources: ProductSources): number {
  if (sources.guard.status !== "ready") return 0
  return sources.guard.locations.filter(location => location.monitoringActive).length
}

function operationalGuardContext(sources: ProductSources): string | null {
  if (sources.guard.status !== "ready") return null
  const locations = sources.guard.locations
  const names = businessContext(locations.map(location => location.businessName))
  const recorded = locations.filter(location => location.monitoringActive).length
  if (locations.length === 0) return null
  const recordedText = recorded > 0
    ? `Monitoring is recorded for ${recorded} ${recorded === 1 ? "location" : "locations"}.`
    : null
  if (recordedText) return names ? `${names}. ${recordedText}` : recordedText
  return names ? sentence(names) : null
}

function isPackageGuard(business: CommercialBusiness): boolean {
  const guard = business.guard
  if (guard.status !== "pending") return false
  if (guard.assignment === "pending_confirmation" || guard.assignment === "recorded") return true
  return guard.locations.some(location => location.nextStep === GUARD_PACKAGE_STEP || location.nextStep === GUARD_ALLOCATION_STEP)
}

function packageContext(businesses: readonly CommercialBusiness[]): string {
  const parts = ["Included in your package. Monitoring setup is pending."]
  for (const business of businesses) {
    if (!isPackageGuard(business)) continue
    const guard = business.guard
    const quantity = guard.includedQuantity
    if (typeof quantity === "number" && quantity > 0) {
      parts.push(`${quantity} ${quantity === 1 ? "location" : "locations"} included.`)
    }
    if (guard.locations.length > 0) {
      parts.push(`Assigned: ${guard.locations.map(location => location.locationName).join(", ")}.`)
    }
    if (guard.assignment === "pending_confirmation") {
      parts.push("Guard location assignment is pending confirmation.")
    }
  }
  parts.push("Monitoring has not started.")
  return parts.join(" ")
}

function guardTile(sources: ProductSources): ProductCard {
  const base = {
    key: "guard" as const,
    name: "Relaunch Guard",
    description: "Ongoing monitoring that alerts you when covered locations need attention.",
    mark: "guard" as const,
  }
  const commercial = sources.commercial
  const readFailed = !!commercial && commercial.reads.guard !== "ok"
  const commercialOk = !!commercial && commercial.reads.guard === "ok"
  const statuses = commercialOk ? contributingStatuses(commercial.businesses, "guard") : []
  const label = commercialOk ? summaryLabel(statuses) : null
  const recorded = recordedMonitoring(sources)
  const verifiedActive = statuses.includes("active")
  const canOpen = sources.guard.status === "ready" && (verifiedActive || recorded > 0)
  const knownAbsence = label === STATUS_LABEL.not_subscribed
  const recordedEntitlement = label !== null && label !== STATUS_LABEL.not_subscribed && label !== STATUS_UNAVAILABLE
  const group: ProductGroup = recorded > 0 || recordedEntitlement
    ? "yours"
    : label === STATUS_UNAVAILABLE || (!knownAbsence && (readFailed || sources.guard.status === "unavailable"))
      ? "unconfirmed"
      : "explore"

  const context: string[] = []
  if (commercialOk) {
    const detail = detailLines(commercial.businesses, "guard")
    if (group === "yours" && detail) context.push(sentence(detail))
    const locations = commercial.businesses.flatMap(business => business.guard.locations)
    if (locations.some(location => location.allocation === "preview" && location.monitoringRecorded)) {
      context.push("Your existing Guard monitoring is unchanged.")
    }
    if (recorded > 0) context.push(`Monitoring is recorded for ${recorded} ${recorded === 1 ? "location" : "locations"}.`)
  } else if (sources.guard.status === "ready") {
    const operational = operationalGuardContext(sources)
    if (operational) context.push(operational)
  }
  if (readFailed) context.push("Status temporarily unavailable.")

  const locations = commercialOk ? commercial.businesses.flatMap(business => business.guard.locations) : []
  const packaged = commercialOk ? commercial.businesses.filter(isPackageGuard) : []
  const packagePending = packaged.length > 0
    && statuses.length > 0
    && statuses.every(status => status === "pending")
    && !locations.some(location => location.monitoringRecorded)
  const next = locations.find(location => location.nextStep)?.nextStep ?? null
  let unavailableReason: string | null = null
  if (readFailed && recorded > 0) unavailableReason = GUARD_DETAILS_UNAVAILABLE
  else if (readFailed || (sources.guard.status === "unavailable" && !commercialOk)) unavailableReason = GUARD_UNCONFIRMED
  else if (sources.guard.status === "unavailable" && group === "yours") unavailableReason = GUARD_WORKSPACE_UNCONFIRMED

  const showLabel = label !== null
    && label !== STATUS_LABEL.not_subscribed
    && !(knownAbsence && recorded > 0)
    && label !== STATUS_UNAVAILABLE
  return {
    ...base,
    group,
    status: group === "unconfirmed" ? "unavailable" : canOpen ? "open" : "exploring",
    statusLabel: packagePending
      ? "Setup pending"
      : label === STATUS_UNAVAILABLE || group === "unconfirmed"
        ? STATUS_UNAVAILABLE
        : showLabel
          ? label
          : undefined,
    context: packagePending
      ? packageContext(packaged)
      : group === "explore"
        ? joinParts([...context, "Relaunch Guard monitoring is not open for enrolment yet."])
        : joinParts(context),
    actions: canOpen
      ? [openDashboard("/portal/guard")]
      : [],
    attention: label === STATUS_UNAVAILABLE
      ? null
      : next ?? (packagePending && packaged.some(business => business.guard.assignment === "pending_confirmation")
        ? "Guard location assignment is pending confirmation."
        : null),
    unavailableReason,
    absenceConfirmed: group === "explore" && knownAbsence,
  }
}

function telloyaTile(commercial?: CommercialProjection): ProductCard {
  const base = {
    key: "telloya" as const,
    name: "Telloya",
    description: "Your AI receptionist for missed calls, enquiries and callback follow-up.",
    mark: "telloya" as const,
  }
  if (!commercial) {
    return {
      ...base,
      group: "explore",
      status: "exploring",
      context: null,
      actions: exploreActions("telloya"),
      attention: null,
      unavailableReason: null,
    }
  }
  if (commercial.reads.telloya !== "ok") {
    return {
      ...base,
      group: "unconfirmed",
      status: "unavailable",
      statusLabel: STATUS_UNAVAILABLE,
      context: null,
      actions: [],
      attention: null,
      unavailableReason: UNAVAILABLE,
    }
  }
  const statuses = contributingStatuses(commercial.businesses, "telloya")
  const locations = commercial.businesses.flatMap(business => business.telloya.locations)
  const label = summaryLabel(statuses)
  const lines = detailLines(commercial.businesses, "telloya")
  if (label === STATUS_UNAVAILABLE) {
    return {
      ...base,
      group: "unconfirmed",
      status: "unavailable",
      statusLabel: STATUS_UNAVAILABLE,
      context: lines ? sentence(lines) : null,
      actions: [],
      attention: null,
      unavailableReason: UNAVAILABLE,
    }
  }
  const remainingSetup = locations.find(location =>
    (location.status === "setup" || location.status === "pending" || location.status === "ready_for_provider") && location.nextStep,
  )?.nextStep
  const next = remainingSetup
    ?? (statuses.includes("pending") && !statuses.includes("active") && !statuses.includes("pilot") && !statuses.includes("suspended")
      ? TELLOYA_NOT_ACTIVE
      : null)
  const subscribed = label !== STATUS_LABEL.not_subscribed
  const canOpenWorkspace = telloyaWorkspaceEnabled()
    && (statuses.includes("active") || statuses.includes("pilot") || statuses.includes("suspended"))
  const structuredSetup = commercialSetupHandoverReadEnabled()
    && statuses.some(status => status === "setup" || status === "ready_for_provider")
  const setupLink: ProductAction[] = structuredSetup
    ? [{ label: "Continue setup", href: SETUP_HREF, kind: "view_setup" }]
    : []
  const cancelledOnly = statuses.includes("cancelled")
    && !statuses.includes("active")
    && !statuses.includes("pilot")
    && !statuses.includes("setup")
    && !statuses.includes("ready_for_provider")
    && !statuses.includes("pending")
    && !statuses.includes("suspended")
    && !statuses.includes("expired")
  const suspendedOnly = statuses.includes("suspended")
    && !statuses.includes("active")
    && !statuses.includes("pilot")
    && !statuses.includes("setup")
    && !statuses.includes("ready_for_provider")
    && !statuses.includes("pending")
    && !statuses.includes("expired")
    && !statuses.includes("cancelled")
  if (!subscribed) {
    return {
      ...base,
      group: "explore",
      status: "exploring",
      context: null,
      actions: exploreActions("telloya"),
      attention: null,
      unavailableReason: null,
      absenceConfirmed: true,
    }
  }
  const contextParts = [
    lines ? sentence(lines) : null,
    statuses.includes("active") || statuses.includes("pilot") ? telloyaDevTestingNotice() : null,
    statuses.includes("suspended") && !statuses.includes("active") ? SUSPENDED_NOTICE : null,
  ]
  const endedActions = cancelledOnly ? [viewAccount()] : []
  const suspendedSupport = suspendedOnly ? [contactSupport()] : []
  return {
    ...base,
    group: "yours",
    status: canOpenWorkspace ? "open" : "exploring",
    statusLabel: label,
    context: joinParts(contextParts),
    actions: canOpenWorkspace
      ? uniqueActions([openDashboard("/portal/telloya"), ...setupLink, ...suspendedSupport, ...endedActions])
      : uniqueActions([...setupLink, ...endedActions, ...suspendedSupport]),
    attention: cancelledOnly || (statuses.includes("active") && !remainingSetup) || (suspendedOnly && !remainingSetup)
      ? null
      : next,
    unavailableReason: null,
  }
}

function requestLines(requests: readonly { product: string; businessName: string | null; statusLabel: string }[]): string {
  return requests.map(request => {
    const place = request.businessName ? `${request.product} for ${request.businessName}` : request.product
    return `${place}: ${request.statusLabel}.`
  }).join(" ")
}

function offerActions(requests: readonly OnboardingRequestView[]): ProductAction[] {
  if (!commercialOfferReadEnabled()) return []
  const eligible = requests.filter(request => request.offerRef && request.offerState === "eligible")
  const accepted = requests.filter(request => request.offerRef && request.offerState === "accepted")
  const multi = eligible.length + accepted.length > 1
  return [
    ...eligible.map(request => {
      const place = !multi
        ? ""
        : request.businessName
          ? ` · ${request.businessName}`
          : request.offerRef
            ? ` · ${request.offerRef}`
            : ""
      return {
        label: `Review your offer${place}`,
        href: request.product === "Telloya"
          ? telloyaJourneyHref(`/portal/onboarding/offer/${request.offerRef}`)
          : `/portal/onboarding/offer/${request.offerRef}`,
        kind: "review_offer" as const,
      }
    }),
    ...accepted.map(request => {
      const place = !multi
        ? ""
        : request.businessName
          ? ` · ${request.businessName}`
          : request.offerRef
            ? ` · ${request.offerRef}`
            : ""
      return {
        label: `View accepted offer${place}`,
        href: request.product === "Telloya"
          ? telloyaJourneyHref(`/portal/onboarding/offer/${request.offerRef}`)
          : `/portal/onboarding/offer/${request.offerRef}`,
        kind: "view_accepted_offer" as const,
      }
    }),
  ]
}

function historyRequest(request: { stage: string; statusLabel: string }) {
  return request.stage === "declined" || request.stage === "closed" || request.statusLabel === "Request closed"
}

/**
 * A recorded onboarding request is less authoritative than a real entitlement.
 * It never replaces that status, and a failed read never becomes Not subscribed.
 * A closed request stays in history and does not make the service look active.
 * A failed onboarding read keeps a known commercial status, including a mixed
 * location or business summary and the access already decided for that card.
 * It is unconfirmed only when the commercial read is already unavailable, or
 * the only known value is Not subscribed and an unseen request may exist.
 */
function applyOnboarding(card: ProductCard, onboarding: ProductSources["onboarding"]): ProductCard {
  if (!onboarding) return card
  if (onboarding.status !== "ready") {
    if (card.statusLabel === STATUS_UNAVAILABLE || card.group === "unconfirmed") return card
    if (card.absenceConfirmed || card.statusLabel === STATUS_LABEL.not_subscribed) {
      return {
        ...card,
        group: "unconfirmed",
        status: "unavailable",
        statusLabel: STATUS_UNAVAILABLE,
        context: null,
        actions: [],
        attention: null,
        unavailableReason: "We couldn't confirm the service status just now. This does not say whether the service is active.",
        absenceConfirmed: undefined,
      }
    }
    return card
  }
  if (onboarding.requests.length === 0) return card
  const open = onboarding.requests.filter(request => !historyRequest(request))
  const historyOnly = open.length === 0
  const visible = historyOnly ? onboarding.requests : open
  const lines = requestLines(visible)
  const labels = [...new Set(visible.map(request => request.statusLabel))]
  const recorded = labels.length === 1 ? labels[0] : "Status varies by request"
  const summary = recorded === STATUS_LABEL.active ? "Request in progress" : recorded
  const authoritative = !!card.statusLabel
    && card.statusLabel !== STATUS_LABEL.not_subscribed
    && card.statusLabel !== STATUS_UNAVAILABLE
  const progress: ProductAction = {
    label: historyOnly ? "View previous request" : authoritative ? "View progress" : "View progress",
    href: PROGRESS_HREF,
    kind: "track_progress",
  }
  const offers = offerActions(open)
  if (authoritative || historyOnly) {
    const skipOnboardingCopy = postActivationLabel(card.statusLabel)
    const keep = card.actions.filter(action => action.href !== PROGRESS_HREF)
    const retained = authoritative
      ? keep.filter(action => action.kind !== "discover" && (skipOnboardingCopy || action.kind !== "enquire"))
      : keep
    const continueSetup = retained.filter(action => action.kind === "view_setup")
    const rest = retained.filter(action => action.kind !== "view_setup")
    const hasLifecycleCta = continueSetup.length > 0
      || rest.some(action => action.kind === "open_workspace" || action.kind === "view_account")
    return {
      ...card,
      context: skipOnboardingCopy ? card.context : joinParts([card.context, lines]),
      actions: uniqueActions([
        ...continueSetup,
        ...(skipOnboardingCopy ? [] : offers),
        ...rest,
        ...(skipOnboardingCopy || hasLifecycleCta ? [] : [progress]),
      ]),
      unavailableReason: null,
    }
  }
  const serviceUnknown = card.statusLabel === STATUS_UNAVAILABLE || card.group === "unconfirmed"
  return {
    ...card,
    group: "yours",
    status: "exploring",
    statusLabel: summary,
    context: lines,
    actions: uniqueActions([...offers, progress]),
    attention: visible.length === 1 ? visible[0].nextStep : null,
    unavailableReason: serviceUnknown
      ? "We couldn't confirm the service status just now. This does not say whether the service is active."
      : null,
  }
}

function offerReference(href: string): string | null {
  const match = href.match(/\/portal\/onboarding\/offer\/(VC-[0-9]{2}-[A-HJ-NP-Z2-9]{6})(?:\?|$)/)
  return match?.[1] ?? null
}

function serviceContext(services: readonly TelloyaServiceRecord[]): string | null {
  const names = [...new Set(services.map(service => service.businessName.trim()).filter(name => name.length > 0))]
  const plans = [...new Set(services.map(service => service.plan).filter((plan): plan is NonNullable<TelloyaServiceRecord["plan"]> => !!plan))]
  const place = businessContext(names)
  const plan = plans.length === 1 ? `${plans[0]} plan` : null
  return [place, plan].filter((part): part is string => !!part).join(" · ") || null
}

/**
 * Payment and setup come from the handover projection, not from a next-step sentence
 * and not from an accepted offer on its own. A failed handover read leaves the card unchanged.
 */
function operationalEntitlement(card: ProductCard): boolean {
  return card.statusLabel === STATUS_LABEL.active
    || card.statusLabel === STATUS_LABEL.pilot
    || card.statusLabel === STATUS_LABEL.suspended
    || card.statusLabel === "Partially active"
}

function applyTelloyaServices(card: ProductCard, services: TelloyaServiceRead | undefined): ProductCard {
  if (services?.status === "unavailable") {
    if (operationalEntitlement(card) && telloyaWorkspaceEnabled()) return card
    const retained = card.actions.filter(action => action.kind !== "complete_payment" && action.kind !== "review_offer" && action.kind !== "view_setup")
    return {
      ...card,
      actions: uniqueActions([
        { label: "Try Setup Centre again", href: SETUP_HREF, kind: "view_setup" },
        { label: "Contact support", href: SETUP_CONTACT_SUPPORT_HREF, kind: "enquire" },
        ...retained,
      ]),
      attention: null,
      unavailableReason: "We couldn't open Setup Centre just now. This does not say whether payment was recorded. Try again, or contact support. Do not start another payment.",
    }
  }
  if (!services || services.status !== "ready" || services.services.length === 0) return card
  if (card.statusLabel === STATUS_LABEL.cancelled) {
    return {
      ...card,
      actions: uniqueActions([viewAccount(), ...card.actions.filter(action => action.kind !== "view_setup" && action.kind !== "track_progress")]),
    }
  }
  const rows = services.services
  const byReference = new Map(rows.map(service => [service.reference, service]))
  const verifiedSetup = rows.filter(service => service.financialStatus === "verified" && inCustomerSetup(service.operationalStatus))
  const live = rows.filter(service => service.operationalStatus === "active")
  const suspended = rows.filter(service => service.operationalStatus === "suspended")
  const checking = rows.some(service => service.financialStatus === "unverified")
  const actions: ProductAction[] = []
  if (verifiedSetup.length > 0) {
    actions.push({
      label: setupCtaLabel(verifiedSetup),
      href: SETUP_HREF,
      kind: "view_setup",
    })
    if (verifiedSetup.some(service => service.devReview)) {
      actions.push({
        label: "Dashboard preview",
        href: WORKSPACE_HREF,
        kind: "open_workspace",
      })
    }
  }
  if ((live.length > 0 || suspended.length > 0) && telloyaWorkspaceEnabled()) {
    actions.push(openDashboard("/portal/telloya"))
  }
  if (suspended.length > 0 && live.length === 0) {
    actions.push(contactSupport())
  }
  for (const action of card.actions) {
    if (action.kind === "view_setup") {
      if (verifiedSetup.length > 0 || live.length > 0 || suspended.length > 0) continue
      actions.push(action)
      continue
    }
    if (action.kind === "open_workspace") {
      actions.push(action)
      continue
    }
    if (action.kind === "track_progress" || action.kind === "discover") {
      if (verifiedSetup.length > 0 || live.length > 0 || suspended.length > 0 || checking) continue
      actions.push(action)
      continue
    }
    if (action.kind === "enquire") {
      if ((verifiedSetup.length > 0 || live.length > 0 || checking) && suspended.length === 0) continue
      actions.push(action)
      continue
    }
    const reference = offerReference(action.href)
    const service = reference ? byReference.get(reference) : undefined
    if (action.kind === "review_offer") {
      if (service?.financialStatus === "verified" || service?.financialStatus === "unverified") continue
      actions.push(action)
      continue
    }
    if (action.kind === "view_accepted_offer") {
      if (service?.financialStatus === "verified") {
        actions.push(action)
        continue
      }
      if (service?.financialStatus === "unverified") continue
      const place = action.label.includes(" · ") ? action.label.slice(action.label.indexOf(" · ")) : ""
      actions.push({
        label: `Complete payment${place}`,
        href: action.href,
        kind: "complete_payment",
      })
    }
  }
  if (checking && verifiedSetup.length === 0 && live.length === 0 && suspended.length === 0) {
    return {
      ...card,
      group: "yours",
      status: "exploring",
      statusLabel: "Payment checking",
      context: "We're checking your payment. Don't start another payment while verification is in progress.",
      actions: uniqueActions(actions),
      attention: null,
    }
  }
  if (verifiedSetup.length === 0 && live.length === 0 && suspended.length === 0) {
    return { ...card, actions: uniqueActions(actions) }
  }
  const described = verifiedSetup.length > 0 ? verifiedSetup : live.length > 0 ? live : suspended
  const workspaceOpen = (live.length > 0 || suspended.length > 0) && telloyaWorkspaceEnabled()
  return {
    ...card,
    group: "yours",
    status: workspaceOpen ? "open" : "exploring",
    statusLabel: live.length > 0 && (verifiedSetup.length > 0 || suspended.length > 0)
      ? "Partially active"
      : live.length > 0
        ? "Active"
        : suspended.length > 0 && verifiedSetup.length > 0
          ? "Status varies by location"
          : suspended.length > 0
            ? "Suspended"
            : "Setup in progress",
    context: (() => {
      const place = serviceContext(described)
      const notice = live.length > 0
        ? telloyaDevTestingNotice()
        : suspended.length > 0 && live.length === 0
          ? SUSPENDED_NOTICE
          : null
      return joinParts([notice && place ? sentence(place) : place, notice])
    })(),
    actions: uniqueActions(actions),
    attention: null,
  }
}

/**
 * Where a legacy progress URL should send this customer.
 * Mixed paid and unpaid requests stay on the progress page. Null means do not redirect.
 */
export function telloyaLegacyDestination(input: {
  requests: readonly OnboardingRequestView[]
  services: readonly TelloyaServiceRecord[] | null
  workspaceEnabled: boolean
}): "/portal/onboarding/setup" | "/portal/telloya" | null {
  const services = input.services
  if (!services) return null
  const open = input.requests.filter(request => !historyRequest(request))
  const verifiedSetup = services.filter(service => service.financialStatus === "verified" && inCustomerSetup(service.operationalStatus))
  const live = services.filter(service => service.operationalStatus === "active" || service.operationalStatus === "suspended")
  const byReference = new Map(services.map(service => [service.reference, service]))
  const unresolved = open.filter(request => {
    if (!request.offerRef) return true
    const service = byReference.get(request.offerRef)
    return service?.financialStatus !== "verified"
  })
  if (unresolved.length > 0) return null
  if (verifiedSetup.length > 0 && live.length === 0) return SETUP_HREF
  if (live.length > 0 && verifiedSetup.length === 0 && input.workspaceEnabled) return WORKSPACE_HREF
  return null
}

/** Hub-level next actions drawn from owned products, ordered by structured priority. */
export function hubPriorityActions(products: readonly ProductCard[]): ProductAction[] {
  const actionable = products
    .filter(product => product.group === "yours")
    .flatMap(product => product.actions)
    .filter(action => ACTION_PRIORITY[action.kind] <= ACTION_PRIORITY.track_progress)
  return uniqueActions(actionable)
}

export function presentProducts(sources: ProductSources): ProductCard[] {
  return [
    recoveryTile(sources),
    guardTile(sources),
    applyTelloyaServices(
      applyOnboarding(telloyaTile(sources.commercial), sources.onboarding),
      sources.telloyaServices,
    ),
  ]
}
