import { redirect } from "next/navigation"
import { portalAvailable } from "@/lib/portal/config"
import { loadCustomerAccount } from "@/lib/portal/account/queries"
import { parseProductContext } from "@/lib/portal/product-context"
import { AccountUnavailable, AccountView } from "./account-view"

export const metadata = { title: "Account" }

export default async function AccountPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  if (!portalAvailable()) redirect("/")
  const query = searchParams ? await searchParams : {}
  const product = parseProductContext(typeof query.product === "string" ? query.product : null)
  const loaded = await loadCustomerAccount()
  if (loaded.status === "unauthenticated") redirect("/login")
  if (loaded.status === "unavailable") return <AccountUnavailable product={product} />
  return <AccountView account={loaded.account} product={product} />
}
