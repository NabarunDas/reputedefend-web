/**
 * Customer-facing message titles and case groups.
 * The stored subject is not rewritten. Full subjects stay on the message page.
 */

import { isMessageSelector, type CustomerMessageThread, type MessageActionStatus } from "./parse"

const CASE_REF = /^(PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}$/
const TRAILING_REF = /\s+[—–·-]\s+(?:(?:Case|Quotation number|Service order|Receipt number)\s+)?(?:(?:PR|RV|QT|SO|RC)-[0-9]{2}-[A-HJ-NP-Z2-9]{6})\b/g
const FRIENDLY_TITLES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^your\b.*\bsubmission pack is ready\b/i, "Your submission pack is ready"],
  [/^your\b.*\bpreparation is complete\b/i, "Your preparation is complete"],
  [/^payment received\b/i, "Payment received"],
  [/^(?:pay for your|payment requested)\b/i, "Your payment link"],
  [/^your\b.*\bquotation\b/i, "Your quotation is ready"],
  [/^supporting (?:documents|information)\b/i, "Supporting documents requested"],
  [/^documents needed\b/i, "Supporting documents requested"],
  [/^your\b.*\bservice agreement\b/i, "Your service agreement is ready"],
  [/^your\b.*\bcase-management permission\b/i, "Your case-management permission is ready"],
]

/**
 * Exact customer hosts. A similarly named Vercel hostname is not approved.
 * Production is customer.profilerelaunch.com. DEV develop is the clientcove preview.
 */
const APPROVED_CUSTOMER_HOSTS = new Set([
  "customer.profilerelaunch.com",
  "profilerelaunch-customer-git-develop-clientcove.vercel.app",
])
const ACTION_PATH = /^\/action\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PORTAL_PATH = /^\/portal\/cases\/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}(?:\/payments|\/documents|\/service|\/quotation)?$/
const FOOTER_LINES = new Set([
  "For your security, please never share passwords, verification codes or sign-in credentials.",
  "Restore visibility. Protect your reputation.",
  "https://profilerelaunch.com",
  "ProfileRelaunch",
])
const BUTTON_LABELS = new Set([
  "Review service agreement",
  "Review case-management permission",
  "Open this secure action",
  "Open payments for this case",
  "Open documents for this case",
  "Open this case",
  "Open this quotation",
  "Open service and permissions",
  "Upload your documents securely",
])
const URL_TOKEN = /https:\/\/[^\s<>"'`]+/gi
const PORTAL_CONTEXT = /^[a-f0-9]{32}$/

const RETURN_SEARCH = /^\?before=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})&selector=(?:mc|mm)-[a-f0-9]{64}(?:&product=(?:telloya|recovery|guard))?$/
const RETURN_GROUP = /^(?:case-(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}|case-note-[0-9a-f]{1,8}|other-messages)$/
const RETURN_HREF = /^\/portal\/messages(?:\?before=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})&selector=(?:mc|mm)-[a-f0-9]{64}(?:&product=(?:telloya|recovery|guard))?)?#(?:case-(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}|case-note-[0-9a-f]{1,8}|other-messages)$/

export type MessageTextPart = { type: "text"; value: string } | { type: "link"; href: string; label: string }

export type CustomerMessageGroup = {
  id: string
  label: string
  businessName: string | null
  threads: CustomerMessageThread[]
  latestActivityAt: string
}

export function messageTitle(subject: string): string {
  const compact = subject.replace(/\s+/g, " ").trim()
  const withoutBrand = compact
    .replace(/^(?:ProfileRelaunch\s*[—–·-]\s*)/i, "")
    .replace(/\bProfileRelaunch\b\s*/gi, "")
  const withoutRefs = withoutBrand
    .replace(TRAILING_REF, "")
    .replace(/^[—–·-]\s+/, "")
    .replace(/\s+[—–-]\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim()
  const basis = withoutRefs.length > 0 ? withoutRefs : compact
  for (const [pattern, title] of FRIENDLY_TITLES) {
    if (pattern.test(basis)) return title
  }
  return basis
}

export function messageParagraphs(body: string): string[] {
  const blocks = body.split(/\n{2,}/).map(block => block.trim()).filter(block => block.length > 0)
  if (blocks.length === 0) return [body]
  const expanded: string[] = []
  for (const block of blocks) {
    const lines = block.split("\n")
    const grouped: string[] = []
    let bullets: string[] = []
    let prose: string[] = []
    const flushProse = () => {
      if (prose.length > 0) {
        grouped.push(prose.join("\n"))
        prose = []
      }
    }
    const flushBullets = () => {
      if (bullets.length > 0) {
        grouped.push(bullets.join("\n"))
        bullets = []
      }
    }
    for (const line of lines) {
      if (/^[-•]\s+\S/.test(line.trim())) {
        flushProse()
        bullets.push(line.trim())
      } else {
        flushBullets()
        prose.push(line)
      }
    }
    flushProse()
    flushBullets()
    expanded.push(...(grouped.length > 0 ? grouped : [block]))
  }
  return expanded
}

export function messageListItems(block: string): string[] | null {
  const lines = block.split("\n").map(line => line.trim()).filter(Boolean)
  if (lines.length === 0 || !lines.every(line => /^[-•]\s+\S/.test(line))) return null
  return lines.map(line => line.replace(/^[-•]\s+/, ""))
}

function approvedCustomerHost(hostname: string): boolean {
  return APPROVED_CUSTOMER_HOSTS.has(hostname)
}

/** An exact Production or DEV customer action or portal URL. Anything else stays text. */
export function approvedCustomerMessageUrl(token: string): string | null {
  if (!token.startsWith("https://") || token.includes("\\") || /[\s<>"'`]/.test(token)) return null
  let url: URL
  try {
    url = new URL(token)
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null
  if (url.port !== "" || url.search !== "" || url.hash !== "") return null
  if (!approvedCustomerHost(url.hostname)) return null
  if (!ACTION_PATH.test(url.pathname) && !PORTAL_PATH.test(url.pathname)) return null
  const canonical = `https://${url.hostname}${url.pathname}`
  return token === canonical ? canonical : null
}

function hrefPath(href: string): string {
  try {
    return href.startsWith("https://") ? new URL(href).pathname : href
  } catch {
    return href
  }
}

function isSecureActionHref(href: string): boolean {
  return ACTION_PATH.test(hrefPath(href))
}

function sameCustomerPath(left: string, right: string): boolean {
  return hrefPath(left) === hrefPath(right)
}

function caseReferenceOf(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ""
  return CASE_REF.test(trimmed) ? trimmed : null
}

export type MessageActionKind = "quotation" | "service" | "payments" | "documents"

function kindFromKnownTitle(title: string): MessageActionKind | null {
  if (title === "Your quotation is ready") return "quotation"
  if (title === "Your service agreement is ready") return "service"
  if (title === "Your case-management permission is ready") return "service"
  if (title === "Supporting documents requested") return "documents"
  return null
}

/**
 * Specific action language only. Do not match a bare "quotation" — operational
 * agreement and permission emails mention the paid-service quotation in passing.
 */
function kindFromSpecificCopy(text: string): MessageActionKind | null {
  if (!text.trim()) return null
  if (/\bcase-management permission\b/i.test(text)) return "service"
  if (/\boperational service agreement\b/i.test(text)) return "service"
  if (/\bdocuments needed\b/i.test(text) || /\bsupporting documents requested\b/i.test(text)) return "documents"
  if (/\bupload your documents securely\b/i.test(text)) return "documents"
  if (/\bplease use the secure button below to upload your documents\b/i.test(text)) return "documents"
  if (/\byour quotation is ready\b/i.test(text) || /\bquotation is ready to review\b/i.test(text)) return "quotation"
  if (/\breview your quotation\b/i.test(text) || /\breview and accept (?:this |the |your )?quotation\b/i.test(text)) return "quotation"
  if (/\bopen the secure link below to review your quotation\b/i.test(text)) return "quotation"
  if (/\bquotation has already been accepted\b/i.test(text) || /\baccept this quotation\b/i.test(text)) return "quotation"
  if (/\bplease review and accept the (?:operational )?service agreement\b/i.test(text)) return "service"
  if (/\bservice agreement is ready\b/i.test(text)) return "service"
  return null
}

function kindFromPortalPath(body: string): MessageActionKind | null {
  if (/\/portal\/cases\/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/quotation(?:\s|$)/i.test(body)) return "quotation"
  if (/\/portal\/cases\/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/payments(?:\s|$)/i.test(body)) return "payments"
  if (/\/portal\/cases\/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/documents(?:\s|$)/i.test(body)) return "documents"
  if (/\/portal\/cases\/(?:PR|RV)-[0-9]{2}-[A-HJ-NP-Z2-9]{6}\/service(?:\s|$)/i.test(body)) return "service"
  return null
}

export function messageActionKind(subject: string | null | undefined, body: string): MessageActionKind | null {
  const title = subject ? messageTitle(subject) : ""
  return kindFromKnownTitle(title)
    ?? kindFromSpecificCopy(title)
    ?? kindFromSpecificCopy(subject ?? "")
    ?? kindFromSpecificCopy(body)
    ?? kindFromPortalPath(body)
}

function portalDetailsPath(reference: string, kind: MessageActionKind | null): string | null {
  const suffix = kind === "quotation"
    ? "/quotation"
    : kind === "service"
      ? "/service"
      : kind === "payments"
        ? "/payments"
        : kind === "documents"
          ? "/documents"
          : ""
  const href = `/portal/cases/${reference}${suffix}`
  return PORTAL_PATH.test(href) ? href : null
}

export function customerMessageLinkLabel(href: string): string {
  try {
    const path = href.startsWith("https://") ? new URL(href).pathname : href
    if (ACTION_PATH.test(path)) return "Open this secure action"
    if (path.endsWith("/payments")) return "Open payments for this case"
    if (path.endsWith("/documents")) return "Open documents for this case"
    if (path.endsWith("/service")) return "Open service and permissions"
    if (path.endsWith("/quotation")) return "Open this quotation"
    if (PORTAL_PATH.test(path)) return "Open this case"
  } catch {
    return "Open link"
  }
  return "Open link"
}

export function messageTextParts(
  value: string,
  options: { linkSecureActions?: boolean } = {},
): MessageTextPart[] {
  const parts: MessageTextPart[] = []
  const pattern = new RegExp(URL_TOKEN.source, "gi")
  let cursor = 0
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0
    const href = approvedCustomerMessageUrl(match[0])
    if (!href) continue
    if (options.linkSecureActions === false && isSecureActionHref(href)) continue
    if (index > cursor) parts.push({ type: "text", value: value.slice(cursor, index) })
    parts.push({ type: "link", href, label: customerMessageLinkLabel(href) })
    cursor = index + match[0].length
  }
  if (cursor < value.length || parts.length === 0) parts.push({ type: "text", value: value.slice(cursor) })
  return parts
}

function noteId(value: string): string {
  let hash = 0
  for (const char of value) hash = (Math.imul(hash, 33) + char.charCodeAt(0)) >>> 0
  return `case-note-${hash.toString(16)}`
}

export function groupCustomerMessages(threads: CustomerMessageThread[]): CustomerMessageGroup[] {
  const order: string[] = []
  const buckets = new Map<string, CustomerMessageThread[]>()
  for (const thread of threads) {
    const key = thread.caseReference ? `case:${thread.caseReference}` : "other"
    const bucket = buckets.get(key)
    if (bucket) bucket.push(thread)
    else {
      buckets.set(key, [thread])
      order.push(key)
    }
  }
  return order.map(key => {
    const items = [...(buckets.get(key) ?? [])].sort((left, right) => (
      left.activityAt < right.activityAt ? 1 : left.activityAt > right.activityAt ? -1 : 0
    ))
    const reference = items[0]?.caseReference ?? null
    const businessName = reference ? items.find(item => item.businessName)?.businessName ?? null : null
    const id = !reference ? "other-messages" : CASE_REF.test(reference) ? `case-${reference}` : noteId(reference)
    return {
      id,
      label: reference ? `Case ${reference}` : "Other messages",
      businessName,
      threads: items,
      latestActivityAt: items[0]?.activityAt ?? "",
    }
  }).sort((left, right) => {
    if (left.latestActivityAt !== right.latestActivityAt) return left.latestActivityAt < right.latestActivityAt ? 1 : -1
    return left.label < right.label ? -1 : left.label > right.label ? 1 : 0
  })
}

export function messageCountLabel(count: number, partial: boolean): string {
  const noun = count === 1 ? "message" : "messages"
  return partial ? `${count} ${noun} on this page` : `${count} ${noun}`
}

export function messagesArePartial(input: { earlier: boolean; complete: boolean }): boolean {
  return input.earlier || !input.complete
}

export function messagesReturnHref(search: string, groupId: string): string | null {
  if (search !== "" && !RETURN_SEARCH.test(search)) return null
  if (!RETURN_GROUP.test(groupId)) return null
  const href = `/portal/messages${search}#${groupId}`
  return RETURN_HREF.test(href) ? href : null
}

export function isMessagesReturnHref(value: string): boolean {
  return RETURN_HREF.test(value)
}

export type PresentedPortalMessage = {
  reading: string
  original: string
  action: { href: string; label: string } | null
  showOriginal: boolean
}

function firstApprovedUrl(body: string): string | null {
  const pattern = new RegExp(URL_TOKEN.source, "gi")
  for (const match of body.matchAll(pattern)) {
    const href = approvedCustomerMessageUrl(match[0])
    if (href) return href
  }
  return null
}

function isFooterOrBrandLine(value: string): boolean {
  const trimmed = value.trim()
  if (FOOTER_LINES.has(trimmed)) return true
  if (BUTTON_LABELS.has(trimmed)) return true
  if (/^https:\/\/(?:www\.)?profilerelaunch\.com\/?$/i.test(trimmed)) return true
  if (/^Company number\b/i.test(trimmed)) return true
  if (/^Registered office:/i.test(trimmed)) return true
  if (/^Trading as ProfileRelaunch\b/i.test(trimmed)) return true
  if (/^Telloya is operated by ProfileRelaunch Ltd\.?$/i.test(trimmed)) return true
  return false
}

function isRetiredSecureLinkSentence(value: string): boolean {
  const trimmed = value.trim().replace(/[.!?]+$/, "").trim()
  if (!trimmed) return false
  if (BUTTON_LABELS.has(trimmed) || BUTTON_LABELS.has(value.trim())) return true
  if (/\bopen (?:the |this )?secure (?:link|action)\b/i.test(trimmed)) return true
  if (/\bthrough the secure link\b/i.test(trimmed)) return true
  if (/\bthis secure link expires\b/i.test(trimmed)) return true
  if (/\bplease use the secure button below to upload your documents\b/i.test(trimmed)) return true
  return false
}

function splitSentences(value: string): string[] {
  const sentences: string[] = []
  let start = 0
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (ch !== "." && ch !== "!" && ch !== "?") continue
    const prev = value[i - 1]
    const next = value[i + 1]
    if (prev && next && /\d/.test(prev) && /\d/.test(next)) continue
    let end = i + 1
    while (end < value.length && /[ \t]/.test(value[end])) end++
    sentences.push(value.slice(start, end))
    start = end
    i = end - 1
  }
  if (start < value.length) sentences.push(value.slice(start))
  return sentences
}

/** Drop obsolete secure-link sentences from completed reading copy; keep the rest of the paragraph. */
function stripRetiredSecureLinkInstructions(value: string): string {
  return value
    .split("\n")
    .map(line => splitSentences(line).filter(sentence => !isRetiredSecureLinkSentence(sentence)).join("").replace(/[ \t]{2,}/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim()
}

export function messageActionNotice(status: MessageActionStatus | null | undefined): string | null {
  if (status === "complete") return "This action is complete."
  if (status === "declined") return "You declined this action."
  if (status === "expired") return "This action has expired."
  if (status === "cancelled") return "This action was cancelled."
  return null
}

export function messageActionButtonLabel(href: string, status: MessageActionStatus | null | undefined): string {
  return status && status !== "pending" ? "View details" : customerMessageLinkLabel(href)
}

export type PortalMessageActionOptions = {
  actionStatus?: MessageActionStatus | null
  caseReference?: string | null
  subject?: string | null
}

function actionIsPending(status: MessageActionStatus | null | undefined): boolean {
  return !status || status === "pending"
}

/**
 * Pending actions keep the approved secure-action URL from the stored email.
 * Completed, declined, expired or cancelled quotation, agreement and permission
 * actions use the authenticated case page. Retired /action tokens are never
 * reused as the portal CTA.
 */
export function portalMessageAction(
  body: string,
  options: PortalMessageActionOptions = {},
): { href: string; label: string } | null {
  const approved = firstApprovedUrl(body)
  if (actionIsPending(options.actionStatus)) {
    return approved
      ? { href: approved, label: messageActionButtonLabel(approved, options.actionStatus) }
      : null
  }
  const reference = caseReferenceOf(options.caseReference)
  const kind = messageActionKind(options.subject, body)
  if (reference) {
    const href = portalDetailsPath(reference, kind)
    if (href) return { href, label: "View details" }
  }
  if (approved && !isSecureActionHref(approved)) {
    return { href: approved, label: "View details" }
  }
  return null
}

function stripPresentedActionUrls(value: string, actionHref: string | null, retireSecureActions: boolean): string {
  const pattern = new RegExp(URL_TOKEN.source, "gi")
  let changed = false
  const next = value.replace(pattern, match => {
    const href = approvedCustomerMessageUrl(match)
    if (!href) return match
    if (actionHref && sameCustomerPath(href, actionHref)) {
      changed = true
      return ""
    }
    if (retireSecureActions && isSecureActionHref(href)) {
      changed = true
      return ""
    }
    return match
  })
  if (!changed) return value
  return next.replace(/[ \t]{2,}/g, " ").replace(/ ?\n ?/g, "\n").trim()
}

/**
 * Portal reading copy: keep the original body immutable, strip branding and
 * footer repetition, and surface one approved action as a button.
 * Untrusted URLs stay plain text. Completion comes from the linked action
 * status, not from a closed conversation label. Obsolete /action URLs are
 * not shown as buttons in the reading copy.
 */
export function presentPortalMessage(
  body: string,
  options: PortalMessageActionOptions = {},
): PresentedPortalMessage {
  const original = body
  const action = portalMessageAction(body, options)
  const retireSecureActions = !actionIsPending(options.actionStatus)
  const kept = messageParagraphs(body).flatMap(paragraph => {
    const trimmed = paragraph.trim()
    if (isFooterOrBrandLine(trimmed)) return []
    const approved = approvedCustomerMessageUrl(trimmed)
    if (action && approved && sameCustomerPath(approved, action.href)) return []
    if (approved && retireSecureActions && isSecureActionHref(approved)) return []
    if (action && trimmed === action.href) return []
    const withoutRetired = retireSecureActions ? stripRetiredSecureLinkInstructions(trimmed) : trimmed
    if (!withoutRetired) return []
    const cleaned = stripPresentedActionUrls(withoutRetired, action?.href ?? null, retireSecureActions)
    if (!cleaned.trim()) return []
    const cleanedApproved = approvedCustomerMessageUrl(cleaned.trim())
    if (action && cleanedApproved && sameCustomerPath(cleanedApproved, action.href)) return []
    return [cleaned]
  })
  const reading = kept.join("\n\n").trim()
  const showOriginal = original.trim().length > 0 && reading !== original.trim()
  return {
    reading,
    original,
    action,
    showOriginal,
  }
}

/** Storage for one message under one portal session. A direct link or another account does not match. */
export function messagesReturnStorageKey(portalContext: string, selector: string): string | null {
  if (!PORTAL_CONTEXT.test(portalContext) || !isMessageSelector(selector)) return null
  return `pr-messages-return:${portalContext}:${selector}`
}
