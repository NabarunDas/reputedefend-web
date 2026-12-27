import { SignOutButton } from "../sign-out-button"
import type { CustomerAccount } from "@/lib/portal/account/parse"
import { PageHeading, StatePanel, SupportLinks } from "@/components/portal-ui"
import { legalIdentity } from "../../../../../lib/legal"
import { brandSiteUrl } from "../../../../../lib/brand"
import type { PortalProductContext } from "@/lib/portal/product-context"
import styles from "../payments/transaction.module.css"

export function AccountUnavailable({ product = null }: { product?: PortalProductContext | null }) {
  const telloya = product === "telloya"
  return (
    <div className="account-page">
      <StatePanel title="Account">
        <h2>We couldn&apos;t load your account</h2>
        <p>Refresh the page and try again. If the problem continues, contact {telloya ? "Telloya" : "ProfileRelaunch"}.</p>
        <SupportLinks
          email={legalIdentity.contactEmail}
          contactHref={telloya ? "/portal/messages?product=telloya" : `${brandSiteUrl}/contact`}
          backHref={telloya ? "/portal/telloya" : "/portal"}
          backLabel={telloya ? "Back to Telloya" : "Back to dashboard"}
        />
      </StatePanel>
    </div>
  )
}

export function AccountView({
  account,
  product = null,
}: {
  account: CustomerAccount
  product?: PortalProductContext | null
}) {
  const telloya = product === "telloya"
  return (
    <div className={telloya ? "account-page" : `account-page ${styles.page}`}>
      <header className={telloya ? undefined : `${styles.profile} ${styles.summary}`}>
        <PageHeading
          context={telloya ? "Telloya" : "ProfileRelaunch"}
          title="Account"
          lede={telloya
            ? "These are the contact details on your Telloya account."
            : "These are the contact details on your ProfileRelaunch account."}
        />
        <dl className={telloya ? "account-facts" : `account-facts ${styles.facts}`}>
          <div>
            <dt>Name</dt>
            <dd>{account.name}</dd>
          </div>
          <div>
            <dt>Signed-in email</dt>
            <dd>{account.email}</dd>
          </div>
          <div>
            <dt>Email verification</dt>
            <dd><span className={`${styles.status} ${styles.good}`}>Verified</span></dd>
          </div>
          {account.phone ? (
            <div>
              <dt>Phone</dt>
              <dd>{account.phone}</dd>
            </div>
          ) : null}
          {account.phone ? (
            <div>
              <dt>Phone verification</dt>
              <dd><span className={`${styles.status} ${account.phoneVerified ? styles.good : styles.pending}`}>{account.phoneVerified ? "Verified" : "Not verified"}</span></dd>
            </div>
          ) : null}
        </dl>
      </header>
      <section className={telloya ? undefined : `${styles.panel} ${styles.security}`} aria-labelledby="account-security-heading">
        <h2 id="account-security-heading">Security</h2>
        <p>Signing out ends this browser session. This page does not change your password, email or phone.</p>
        <p>Use the sign-out control when you are finished on a shared device.</p>
      </section>
      <section className={`account-help ${telloya ? "" : styles.panel}`} aria-labelledby="account-help-heading">
        <h2 id="account-help-heading">Need to update your details?</h2>
        <p>Email us and we will confirm the change before it is applied. There is no self-service editor for these details.</p>
        <p className={telloya ? undefined : styles.links}>
          <a className="portal-button" href={`mailto:${legalIdentity.contactEmail}`}>{legalIdentity.contactEmail}</a>
          {telloya
            ? <a className="portal-button secondary" href="/portal/messages?product=telloya">Contact Telloya support</a>
            : <a className="portal-button secondary" href={`${brandSiteUrl}/contact`}>Contact ProfileRelaunch</a>}
        </p>
      </section>
      <SignOutButton />
    </div>
  )
}
