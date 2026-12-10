import "server-only"
import { renderTelloyaControlledTestNotice } from "../../../../lib/email/telloya-test-notice"
import { backend, tokenHash } from "../auth/backend"

/** The verified DEV customer origin. The browser cannot choose another. */
export const DEV_TEST_NOTICE_ORIGIN = "https://profilerelaunch-customer-git-develop-clientcove.vercel.app"

type NoticeRow = Record<string, unknown>

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

export async function previewTestNotice(token: string, subscriptionId: string, locationId: string) {
  const row = await backend().rpc<NoticeRow>("admin_commercial_preview_test_notice_v1", {
    p_token: tokenHash(token),
    p_subscription: subscriptionId,
    p_payload: { locationId, customerOrigin: DEV_TEST_NOTICE_ORIGIN },
  })
  if (row.status !== "ready") return { row, rendered: null }
  const rendered = row.successfulDirect === true
    ? renderTelloyaControlledTestNotice({
        customerName: text(row.customerName),
        receptionistName: text(row.receptionistName) ?? "your receptionist",
        summary: text(row.summary) ?? "",
        callerName: text(row.callerName),
        callbackNumber: text(row.callbackNumber),
        serviceRequested: text(row.serviceRequested),
        jobLocation: text(row.jobLocation),
        callbackWindow: text(row.callbackWindow),
        link: text(row.link) ?? "",
      })
    : null
  return { row, rendered }
}

export async function prepareTestNotice(
  token: string,
  requestId: string,
  subscriptionId: string,
  locationId: string,
) {
  const preview = await previewTestNotice(token, subscriptionId, locationId)
  if (preview.row.status !== "ready" || !preview.rendered || typeof preview.row.summaryId !== "string") {
    return preview.row
  }
  if (preview.row.templateStatus !== "APPROVED" || preview.row.successfulDirect !== true) {
    return {
      status: "denied",
      reason: preview.row.templateStatus === "APPROVED" ? "not_successful_direct_test" : "draft_template",
      queued: false,
      delivered: false,
      live: false,
    }
  }
  return backend().rpc<NoticeRow>("admin_commercial_prepare_test_notice_v1", {
    p_token: tokenHash(token),
    p_request: requestId,
    p_subscription: subscriptionId,
    p_payload: {
      authorizeTestDelivery: true,
      summaryId: preview.row.summaryId,
      locationId,
      customerOrigin: DEV_TEST_NOTICE_ORIGIN,
      renderedHtml: preview.rendered.html,
      renderedText: preview.rendered.text,
    },
  })
}
