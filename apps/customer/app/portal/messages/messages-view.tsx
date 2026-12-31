"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { useSearchParams } from "next/navigation"
import { formatPortalDateTime } from "@/lib/portal/cases/model"
import { PortalLink } from "@/components/portal-link"
import {
  groupCustomerMessages,
  isMessagesReturnHref,
  messageCountLabel,
  messageListItems,
  messageParagraphs,
  messageTextParts,
  messageActionNotice,
  messageTitle,
  messagesArePartial,
  messagesReturnHref,
  messagesReturnStorageKey,
  presentPortalMessage,
} from "@/lib/portal/messages/present"
import type { CustomerMessageDetail, CustomerMessagePage, CustomerMessageThread, MessageActionStatus } from "@/lib/portal/messages/parse"
import { parseProductContext, withProductContext } from "@/lib/portal/product-context"
import { SETUP_CONTACT_SUPPORT_HREF } from "@/lib/portal/onboarding/setup-centre"

function MessageText({ text, linkSecureActions = true }: { text: string; linkSecureActions?: boolean }) {
  const parts = messageTextParts(text, { linkSecureActions })
  return (
    <>
      {parts.map((part, index) => part.type === "link"
        ? <a key={index} className="portal-button" href={part.href}>{part.label}</a>
        : <span key={index}>{part.value}</span>)}
    </>
  )
}

function MessageBody({
  body, linkActions = true, linkSecureActions = true,
}: {
  body: string
  linkActions?: boolean
  linkSecureActions?: boolean
}) {
  return (
    <div className="message-body message-reading">
      {messageParagraphs(body).map((paragraph, paragraphIndex) => {
        const items = messageListItems(paragraph)
        if (items) {
          return (
            <ul key={paragraphIndex} className="message-list">
              {items.map((item, itemIndex) => (
                <li key={itemIndex}>{linkActions ? <MessageText text={item} linkSecureActions={linkSecureActions} /> : item}</li>
              ))}
            </ul>
          )
        }
        return <p key={paragraphIndex} className="preserve-lines">{linkActions ? <MessageText text={paragraph} linkSecureActions={linkSecureActions} /> : paragraph}</p>
      })}
    </div>
  )
}

function MessageEntryBody({
  body, actionStatus, showAction, caseReference, subject,
}: {
  body: string
  actionStatus: MessageActionStatus | null
  showAction: boolean
  caseReference: string | null
  subject: string | null
}) {
  const presented = presentPortalMessage(body, {
    actionStatus: showAction ? actionStatus : null,
    caseReference,
    subject,
  })
  const notice = showAction ? messageActionNotice(actionStatus) : null
  const linkSecureActions = !actionStatus || actionStatus === "pending"
  return (
    <>
      {presented.action ? (
        <p className="attention-action">
          <a className="portal-button" href={presented.action.href}>{presented.action.label}</a>
        </p>
      ) : null}
      {notice ? <p className="message-state">{notice}</p> : null}
      <MessageBody body={presented.reading} linkSecureActions={linkSecureActions} />
      {presented.showOriginal ? (
        <details className="message-original">
          <summary>Original email</summary>
          <MessageBody body={presented.original} linkActions={false} />
        </details>
      ) : null}
    </>
  )
}

export function formatMessageTime(value: string) {
  return formatPortalDateTime(value)
}

export function MessagesUnavailable() {
  return (
    <div className="messages-page state-panel portal-state-panel">
      <h1>Messages</h1>
      <h2>We couldn&apos;t load your messages</h2>
      <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      <p><a className="portal-button secondary" href="/portal">Back to your dashboard</a></p>
    </div>
  )
}

function place(businessName: string | null, locationName: string | null) {
  if (businessName && locationName) return `${businessName}, ${locationName}`
  return businessName || locationName
}

function context(thread: CustomerMessageThread) {
  const where = place(thread.businessName, thread.locationName)
  return [where, thread.caseReference ? `Case ${thread.caseReference}` : null].filter(Boolean).join(" · ")
}

function rememberReturn(portalContext: string, selector: string, search: string, groupId: string) {
  const key = messagesReturnStorageKey(portalContext, selector)
  const href = messagesReturnHref(search, groupId)
  if (!key || !href) return
  try {
    sessionStorage.setItem(key, href)
  } catch {
    // Private browsing can refuse storage. The case hash on the first page still works.
  }
}

function useMessagesReturn(selector: string, portalContext: string, fallback: string) {
  const key = messagesReturnStorageKey(portalContext, selector)
  return useSyncExternalStore(
    onStoreChange => {
      window.addEventListener("storage", onStoreChange)
      return () => window.removeEventListener("storage", onStoreChange)
    },
    () => {
      if (!key) return fallback
      try {
        const stored = sessionStorage.getItem(key)
        return stored && isMessagesReturnHref(stored) ? stored : fallback
      } catch {
        return fallback
      }
    },
    () => fallback,
  )
}

function useMessageHash() {
  return useSyncExternalStore(
    onStoreChange => {
      window.addEventListener("hashchange", onStoreChange)
      return () => window.removeEventListener("hashchange", onStoreChange)
    },
    () => window.location.hash.replace(/^#/, ""),
    () => "",
  )
}

function usePortalProduct() {
  return parseProductContext(useSearchParams().get("product"))
}

export function MessagesView({ page, earlier, portalContext }: { page: CustomerMessagePage; earlier: boolean; portalContext: string }) {
  const product = usePortalProduct()
  const groups = groupCustomerMessages(page.threads)
  const partial = messagesArePartial({ earlier, complete: page.complete })
  const hashId = useMessageHash()
  const hashMatch = hashId && groups.some(group => group.id === hashId) ? hashId : null
  const [chosen, setChosen] = useState<string[] | null>(null)
  const openIds = chosen ?? (hashMatch ? [hashMatch] : groups[0] ? [groups[0].id] : [])
  useEffect(() => {
    if (!hashMatch) return
    try {
      document.getElementById(hashMatch)?.scrollIntoView({ block: "start" })
    } catch {
      // The group stays expanded when the page cannot scroll.
    }
  }, [hashMatch])
  const next = page.nextCursor
  const nextHref = next
    ? withProductContext(`/portal/messages?before=${encodeURIComponent(next.activityAt)}&selector=${encodeURIComponent(next.selector)}`, product)
    : null
  return (
    <div className="messages-page">
      <header className="portal-page-head">
        <div className="portal-page-head-copy">
          <h1>Messages</h1>
          <p className="lead">{product === "telloya"
            ? "Messages for your Telloya workspace. A message for another service stays visible here."
            : "Updates for your cases, with the latest activity first."}</p>
        </div>
      </header>
      {groups.length === 0 ? (
        earlier ? (
          <div className="state-panel messages-empty">
            <p>No earlier messages.</p>
            <p><PortalLink href={withProductContext("/portal/messages", product)}>Back to messages</PortalLink></p>
          </div>
        ) : (
          <div className="state-panel messages-empty">
            <p>You don&apos;t have any messages yet.</p>
            <p>{product === "telloya"
              ? "Telloya updates and support replies will appear here."
              : "Case updates and document requests will appear here."}</p>
            <p>
              <a href={SETUP_CONTACT_SUPPORT_HREF} rel="noopener noreferrer" target="_blank">
                Contact support
              </a>
            </p>
          </div>
        )
      ) : (
        <ul className="message-groups" aria-label="Messages by case">
          {groups.map(group => {
            const open = openIds.includes(group.id)
            const panelId = `${group.id}-messages`
            const count = messageCountLabel(group.threads.length, partial)
            return (
              <li key={group.id} id={group.id} className="message-group">
                <h2 className="message-group-heading">
                  <button
                    type="button"
                    className="message-group-toggle"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => setChosen(current => {
                      const base = current ?? openIds
                      return base.includes(group.id) ? base.filter(id => id !== group.id) : [...base, group.id]
                    })}
                  >
                    <span className="message-group-chevron" aria-hidden="true" />
                    <span className="message-group-copy">
                      <span className="message-group-title">{group.label}</span>
                      {group.businessName ? <span className="message-group-business">{group.businessName}</span> : null}
                      <span className="message-group-meta">
                        <span>{count}</span>
                        <time dateTime={group.latestActivityAt}>{formatMessageTime(group.latestActivityAt)}</time>
                      </span>
                    </span>
                  </button>
                </h2>
                <ul id={panelId} className="message-group-list" hidden={!open}>
                  {group.threads.map(thread => {
                    const title = messageTitle(thread.subject)
                    return (
                      <li key={thread.selector}>
                        <PortalLink
                          className="message-row"
                          href={withProductContext(`/portal/messages/${thread.selector}`, product)}
                          onClick={() => rememberReturn(portalContext, thread.selector, window.location.search, group.id)}
                        >
                          <span className="message-row-title">{title}</span>
                          <time dateTime={thread.activityAt}>{formatMessageTime(thread.activityAt)}</time>
                          <span className="message-row-action">
                            View message
                            <span className="message-chevron" aria-hidden="true">›</span>
                          </span>
                        </PortalLink>
                      </li>
                    )
                  })}
                </ul>
              </li>
            )
          })}
        </ul>
      )}
      {earlier && groups.length > 0 ? (
        <p className="case-pagination"><PortalLink href={withProductContext("/portal/messages", product)}>Back to latest messages</PortalLink></p>
      ) : null}
      {!page.complete && nextHref ? (
        <>
          <p>Older messages are not shown on this page.</p>
          <p className="case-pagination"><PortalLink href={nextHref}>Earlier messages</PortalLink></p>
        </>
      ) : null}
      {partial && groups.length > 0 ? (
        <p className="message-page-note">Counts are for the messages on this page.</p>
      ) : null}
    </div>
  )
}

export function MessageView({ thread, portalContext }: { thread: CustomerMessageDetail; portalContext: string }) {
  const title = messageTitle(thread.subject)
  const where = context(thread)
  const group = groupCustomerMessages([thread])[0]
  const product = usePortalProduct()
  const back = useMessagesReturn(
    thread.selector,
    portalContext,
    withProductContext(group ? `/portal/messages#${group.id}` : "/portal/messages", product),
  )
  return (
    <div className="messages-page">
      <p><PortalLink href={back}>Back to messages</PortalLink></p>
      <h1>{title}</h1>
      <p className="message-state">{thread.state}</p>
      {where ? <p>{where}</p> : null}
      {title !== thread.subject ? (
        <dl className="message-recorded">
          <div>
            <dt>Recorded subject</dt>
            <dd>{thread.subject}</dd>
          </div>
        </dl>
      ) : null}
      <ol className="message-entries">
        {thread.entries.map((entry, index) => (
          <li key={`${entry.at}-${index}`}>
            <article className={`message-entry ${entry.role === "ProfileRelaunch" ? "message-entry-team" : "message-entry-customer"}`}>
              <h2>{entry.role}</h2>
              <p><time dateTime={entry.at}>{formatMessageTime(entry.at)}</time></p>
              {entry.subject && entry.subject !== thread.subject ? <p>{entry.subject}</p> : null}
              <MessageEntryBody
                body={entry.body}
                actionStatus={entry.actionStatus ?? null}
                showAction={entry.role === "ProfileRelaunch"}
                caseReference={thread.caseReference}
                subject={entry.subject ?? thread.subject}
              />
              {entry.delivery ? <p className="message-delivery">{entry.delivery}</p> : null}
            </article>
          </li>
        ))}
      </ol>
      <p className="message-reply">To reply, use the email ProfileRelaunch sent you.</p>
      {!thread.complete ? <p>Earlier messages in this conversation are not shown here.</p> : null}
    </div>
  )
}
