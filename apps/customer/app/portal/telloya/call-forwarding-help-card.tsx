import { PortalLink } from "@/components/portal-link"
import { providerConnectionAssistance, resolveCallForwardingGuide } from "@/lib/portal/telloya/call-forwarding-help"
import { withProductContext } from "@/lib/portal/product-context"
import { telloyaContactHref } from "@/lib/portal/products/enquiry"

export function CallForwardingHelpCard({
  carrierName,
  headingId,
  compact = false,
}: {
  carrierName: string | null
  headingId: string
  compact?: boolean
}) {
  const guide = resolveCallForwardingGuide(carrierName)
  const assistance = providerConnectionAssistance(carrierName)
  const inboxHref = withProductContext("/portal/messages", "telloya")
  return (
    <section className={`ty-card ty-forwarding-help${compact ? " ty-forwarding-help-compact" : ""}`} aria-labelledby={headingId}>
      <h2 id={headingId}>{assistance.unsupported ? "Connection assistance" : compact ? "Telephone setup help" : "Need help forwarding your calls?"}</h2>
      <p>
        {assistance.unsupported
          ? assistance.message
          : carrierName
            ? `Open the UK Call Forwarding Help Centre for ${guide.providerLabel}. Wait until Telloya says the connection is ready before changing any settings. This does not verify forwarding, and it does not turn the receptionist on.`
            : "Open the UK Call Forwarding Help Centre to find your telephone provider. Wait until Telloya says the connection is ready before changing any settings. This does not verify forwarding, and it does not turn the receptionist on."}
      </p>
      <p className="ty-forwarding-help-actions">
        <a href={guide.href} target="_blank" rel="noopener noreferrer">
          {guide.linkLabel}
        </a>
        {telloyaContactHref ? <a href={telloyaContactHref}>Contact Telloya support</a> : null}
        <PortalLink href={inboxHref}>View messages</PortalLink>
      </p>
    </section>
  )
}
