import "server-only"
import {
  renderTelloyaControlledTestNotice,
  renderTelloyaVersionOneNotice,
  telloyaTestNoticeFingerprint,
} from "../../../../lib/email/telloya-test-notice"
import { backend, tokenHash } from "../auth/backend"
import {
  dispatchQueuedTelloyaTestNoticeMail,
  type CentralDispatchStatus,
} from "../communications/central-dispatch"
import type { OutgoingMailProvider } from "../communications/mail"
import { isUuid } from "../records/model"

/** The verified DEV customer origin. The browser cannot choose another. */
export const DEV_TEST_NOTICE_ORIGIN = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

type NoticeRow = Record<string, unknown>

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function snapshot(row: NoticeRow): { html: string; text: string; subject: string } | null {
  const summary = typeof row.summary === "string" ? row.summary : null
  const link = text(row.link)
  const version = typeof row.templateVersion === "number" ? row.templateVersion : null
  if (!summary || !link || version == null || row.successfulDirect !== true) return null
  if (row.templateStatus === "APPROVED" && version === 1) {
    const plain = renderTelloyaVersionOneNotice(summary, link)
    return { ...plain, subject: text(row.subject) ?? "Controlled test summary" }
  }
  return renderTelloyaControlledTestNotice({
    customerName: text(row.customerName),
    receptionistName: text(row.receptionistName) ?? "your receptionist",
    summary,
    callerName: text(row.callerName),
    callbackNumber: text(row.callbackNumber),
    serviceRequested: text(row.serviceRequested),
    jobLocation: text(row.jobLocation),
    callbackWindow: text(row.callbackWindow),
    link,
  })
}

function fingerprint(row: NoticeRow, rendered: { html: string; text: string } | null): string | null {
  if (!rendered) return null
  if (typeof row.summaryId !== "string" || typeof row.locationId !== "string" || typeof row.subscriptionId !== "string") return null
  if (typeof row.recipient !== "string" || typeof row.templateVersion !== "number") return null
  return telloyaTestNoticeFingerprint({
    templateVersion: row.templateVersion,
    summaryId: row.summaryId,
    locationId: row.locationId,
    subscriptionId: row.subscriptionId,
    recipient: row.recipient,
    html: rendered.html,
    text: rendered.text,
  })
}

export async function previewTestNotice(
  token: string,
  subscriptionId: string,
  locationId: string,
  summaryId?: string,
) {
  const row = await backend().rpc<NoticeRow>("admin_commercial_preview_test_notice_v1", {
    p_token: tokenHash(token),
    p_subscription: subscriptionId,
    p_payload: {
      locationId,
      customerOrigin: DEV_TEST_NOTICE_ORIGIN,
      ...(summaryId ? { summaryId } : {}),
    },
  })
  const rendered = row.status === "ready" ? snapshot(row) : null
  return { row, rendered, fingerprint: fingerprint(row, rendered) }
}

export type PreparedNoticeExpectation = {
  locationId: string
  summaryId: string
  templateVersion: number
  contentFingerprint: string
}

function denied(reason: string): NoticeRow {
  return { status: "denied", reason, queued: false, delivered: false, live: false }
}

export async function prepareTestNotice(
  token: string,
  requestId: string,
  subscriptionId: string,
  expected: PreparedNoticeExpectation,
) {
  const preview = await previewTestNotice(token, subscriptionId, expected.locationId, expected.summaryId)
  if (preview.row.status !== "ready" || !preview.rendered || preview.fingerprint == null) return preview.row
  if (preview.row.summaryId !== expected.summaryId || preview.row.locationId !== expected.locationId || preview.row.subscriptionId !== subscriptionId) {
    return denied("preview_stale")
  }
  if (preview.row.templateVersion !== expected.templateVersion || preview.fingerprint !== expected.contentFingerprint) {
    return denied("preview_stale")
  }
  if (preview.row.templateStatus !== "APPROVED") return denied("draft_template")
  if (preview.row.successfulDirect !== true) return denied("not_successful_direct_test")
  if (preview.row.recipientAllowlisted !== true) return denied("recipient_not_allowlisted")
  if (preview.row.dispatchReady !== true) return denied("dispatch_inactive")
  return backend().rpc<NoticeRow>("admin_commercial_prepare_test_notice_v1", {
    p_token: tokenHash(token),
    p_request: requestId,
    p_subscription: subscriptionId,
    p_payload: {
      authorizeTestDelivery: true,
      summaryId: expected.summaryId,
      locationId: expected.locationId,
      customerOrigin: DEV_TEST_NOTICE_ORIGIN,
      templateVersion: expected.templateVersion,
      contentFingerprint: expected.contentFingerprint,
      renderedHtml: preview.rendered.html,
      renderedText: preview.rendered.text,
    },
  })
}

export type TestNoticeLifecycle = "not_queued" | "queued" | "submitted" | "delivered" | "failed" | "unknown"

const FAILED_DELIVERY = new Set([
  "FAILED",
  "BOUNCED",
  "COMPLAINED",
  "SUPPRESSED",
  "TRANSIENT_BOUNCE",
  "UNDETERMINED_BOUNCE",
])

export function testNoticeLifecycle(deliveryStatus: unknown): TestNoticeLifecycle {
  if (typeof deliveryStatus !== "string" || deliveryStatus.length === 0) return "not_queued"
  if (deliveryStatus === "NONE") return "queued"
  if (deliveryStatus === "PROVIDER_ACCEPTED") return "submitted"
  if (deliveryStatus === "DELIVERED") return "delivered"
  if (deliveryStatus === "ACCEPTANCE_UNKNOWN") return "unknown"
  if (FAILED_DELIVERY.has(deliveryStatus)) return "failed"
  return "queued"
}

export function testNoticeLifecycleLabel(lifecycle: TestNoticeLifecycle): string {
  if (lifecycle === "not_queued") return "Not queued"
  if (lifecycle === "queued") return "Queued"
  if (lifecycle === "submitted") return "Submitted"
  if (lifecycle === "delivered") return "Delivered"
  if (lifecycle === "unknown") return "Submitted — acceptance unknown. Do not send again."
  return "Failed"
}

export function lifecycleAfterDispatch(
  current: TestNoticeLifecycle,
  dispatch: CentralDispatchStatus,
): TestNoticeLifecycle {
  if (current === "delivered" || current === "submitted" || current === "failed" || current === "unknown") return current
  if (dispatch === "accepted") return "submitted"
  if (dispatch === "unknown") return "unknown"
  if (dispatch === "dead") return "failed"
  return current === "not_queued" ? "queued" : current
}

async function dispatchStoredNotice(
  communicationId: unknown,
  provider?: OutgoingMailProvider,
): Promise<{ dispatch: CentralDispatchStatus; noticeLifecycle: TestNoticeLifecycle }> {
  if (!isUuid(communicationId)) {
    return { dispatch: "unavailable", noticeLifecycle: "queued" }
  }
  const dispatch = await dispatchQueuedTelloyaTestNoticeMail(communicationId, provider)
  return { dispatch, noticeLifecycle: lifecycleAfterDispatch("queued", dispatch) }
}

function withLifecycle(row: NoticeRow, extra: Record<string, unknown> = {}): NoticeRow {
  const lifecycle = typeof extra.noticeLifecycle === "string"
    ? extra.noticeLifecycle
    : testNoticeLifecycle(row.deliveryStatus ?? row.noticeStatus)
  return {
    ...row,
    ...extra,
    noticeLifecycle: lifecycle,
    delivered: lifecycle === "delivered",
  }
}

/** New queue only. Replay of an existing notice is not sent again. */
export async function queueAndDispatchTestNotice(
  token: string,
  requestId: string,
  subscriptionId: string,
  expected: PreparedNoticeExpectation,
  provider?: OutgoingMailProvider,
) {
  const row = await prepareTestNotice(token, requestId, subscriptionId, expected)
  if (row.status === "queued") {
    const sent = await dispatchStoredNotice(row.communicationId, provider)
    return withLifecycle(row, {
      dispatch: sent.dispatch,
      noticeLifecycle: sent.noticeLifecycle,
      deliveryStatus: sent.noticeLifecycle === "submitted" ? "PROVIDER_ACCEPTED" : row.deliveryStatus,
      noticeStatus: sent.noticeLifecycle === "submitted" ? "PROVIDER_ACCEPTED" : row.deliveryStatus,
    })
  }
  return withLifecycle(row, { dispatch: "skipped" })
}

/**
 * Sends one already queued, unattempted notice. Does not insert another
 * communication. Refuses when acceptance is unknown.
 */
export async function resumeQueuedTestNotice(
  token: string,
  requestId: string,
  subscriptionId: string,
  expected: PreparedNoticeExpectation,
  provider?: OutgoingMailProvider,
) {
  const preview = await previewTestNotice(token, subscriptionId, expected.locationId, expected.summaryId)
  const existing = testNoticeLifecycle(preview.row.noticeStatus)
  if (preview.row.status !== "ready") return withLifecycle(preview.row, { dispatch: "skipped" })
  if (existing === "not_queued") return denied("not_queued")
  if (existing === "unknown") return denied("acceptance_unknown")
  if (existing !== "queued") {
    return withLifecycle({
      status: "replay",
      communicationId: preview.row.communicationId ?? null,
      deliveryStatus: preview.row.noticeStatus,
      noticeStatus: preview.row.noticeStatus,
      queued: true,
      delivered: existing === "delivered",
      live: false,
    }, { dispatch: "skipped", noticeLifecycle: existing })
  }
  const row = await prepareTestNotice(token, requestId, subscriptionId, expected)
  if (row.status !== "replay") {
    if (row.status === "queued") return denied("not_queued")
    return withLifecycle(row, { dispatch: "skipped" })
  }
  const delivery = testNoticeLifecycle(row.deliveryStatus)
  if (delivery === "unknown") return denied("acceptance_unknown")
  if (delivery !== "queued") return withLifecycle(row, { dispatch: "skipped", noticeLifecycle: delivery })
  const sent = await dispatchStoredNotice(row.communicationId, provider)
  return withLifecycle(row, {
    dispatch: sent.dispatch,
    noticeLifecycle: sent.noticeLifecycle,
    deliveryStatus: sent.noticeLifecycle === "submitted" ? "PROVIDER_ACCEPTED" : row.deliveryStatus,
    noticeStatus: sent.noticeLifecycle === "submitted" ? "PROVIDER_ACCEPTED" : row.deliveryStatus,
  })
}
