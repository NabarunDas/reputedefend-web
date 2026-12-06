import Link from "next/link"
import { setupCommandFlags } from "@/lib/commercial/setup-command-flags"
import { commercialSetupQueueEnabled } from "@/lib/commercial/setup-queue-flag"
import { loadSetupQueue } from "@/lib/commercial/setup-queue"
import { requireStaff } from "@/lib/require-staff"
import { Notice } from "../../ui"
import { SetupCustomerList } from "./setup-customer-list"
import { SetupQueueView } from "./setup-queue-view"

export async function SetupQueueScreen({ view }: { view: string | null }) {
  await requireStaff()
  if (!commercialSetupQueueEnabled()) {
    return <Notice tone="blocked">This queue is not enabled. It does not read subscriptions, and it does not start setup.</Notice>
  }
  const items = await loadSetupQueue()
  const flags = setupCommandFlags()
  return <>
    <p>{view === "queue"
      ? <Link href="/telloya/setup">Customer list</Link>
      : <Link href="/commercial/setup?view=queue">Full command queue</Link>}</p>
    {items === null
      ? <Notice tone="warning">The setup queue could not be read. This does not say whether any payment was recorded.</Notice>
      : view === "queue"
        ? <SetupQueueView items={items} {...flags} />
        : <SetupCustomerList items={items} />}
  </>
}
