import Image from "next/image"
import type { CommercialReturnView } from "@/lib/portal/payments/commercial-return-view"
import { CommercialReturnAutoAdvance } from "./auto-advance"
import { PaymentReturnRefresh } from "./refresh"

const toneLabel: Record<CommercialReturnView["tone"], string> = {
  signed_out: "Sign in to continue",
  unavailable: "Status unavailable",
  empty: "Not recorded yet",
  pending: "Being confirmed",
  paid: "Received",
  failed: "Not completed",
}

export function CommercialReturnScreen({ view }: { view: CommercialReturnView }) {
  const telloya = view.brand === "telloya"
  return (
    <section className="commercial-return">
      <CommercialReturnAutoAdvance href={view.autoAdvanceHref} />
      {telloya ? (
        <div className="onboarding-milestone commercial-return-milestone">
          <div className="onboarding-milestone-media" aria-hidden="true">
            <Image
              src="/brand/telloya-cinematic-approved.webp"
              alt=""
              fill
              sizes="(max-width: 768px) 100vw, 832px"
              priority
            />
          </div>
          <Image
            className="onboarding-milestone-lockup"
            src="/brand/telloya-connected-t-lockup.webp"
            alt="Telloya"
            width={360}
            height={120}
            sizes="(max-width: 640px) 70vw, 192px"
            priority
          />
          <div className="onboarding-milestone-copy">
            <p className="commercial-return-kicker">Payment</p>
            <h1>{view.heading}</h1>
            <p className="lead">{toneLabel[view.tone]}</p>
          </div>
        </div>
      ) : (
        <header className="commercial-return-plain">
          <p className="commercial-return-kicker">Payment</p>
          <h1>{view.heading}</h1>
          <p className={`commercial-return-status is-${view.tone}`}>{toneLabel[view.tone]}</p>
        </header>
      )}

      <article className="commercial-return-card">
        {view.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        {view.facts.length > 0 ? (
          <dl className="commercial-return-facts">
            {view.facts.map(fact => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {view.links.length ? (
          <p className="commercial-return-links">
            {view.links.map((link, index) => (
              <a
                key={`${link.href}-${link.label}`}
                className={index === 0 ? "portal-button" : "portal-button secondary"}
                href={link.href}
              >
                {link.label}
              </a>
            ))}
          </p>
        ) : null}
        {view.refresh ? <PaymentReturnRefresh /> : null}
      </article>
    </section>
  )
}
