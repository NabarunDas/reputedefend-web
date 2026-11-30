import Link from "next/link"
import { requireStaff } from "@/lib/require-staff"
import { cleanDevCatalogueRestoreBlock } from "@/lib/ops/dev-clean-r2-restore-gate"
import { PageHeader } from "../../ui"
import { CleanDevCatalogueRestoreForm } from "./form"

export const metadata = { title: "Clean DEV catalogue restore" }

export default async function CleanDevCatalogueRestorePage() {
  await requireStaff()
  const blocked = cleanDevCatalogueRestoreBlock()
  return <section className="page">
    <PageHeader
      title="Clean DEV catalogue restore"
      description="One-time authenticated restore of the approved Telloya catalogue on profilerelaunch-clean-dev. Disabled unless the Preview restore opt-in is set."
    />
    <p><Link href="/operations/jobs">Back to Operations</Link></p>
    <section className="panel">
      {blocked ? (
        <>
          <p>Catalogue restore is not available in this environment.</p>
          <p className="muted">
            Capability stays closed unless Preview sets <code>ADMIN_CLEAN_DEV_CATALOGUE_RESTORE=true</code> with
            clean-DEV Auth opt-in, clean DEV <code>SUPABASE_URL</code>, and external send/live payment/Retell keys off.
            Reason: <code>{blocked}</code>
          </p>
        </>
      ) : (
        <CleanDevCatalogueRestoreForm />
      )}
    </section>
  </section>
}
