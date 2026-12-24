/**
 * Active and suspended Telloya subscriptions from entitlement and provision
 * state. Allocated numbers are not this list.
 */
import "server-only"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { backend, tokenHash } from "../auth/backend"
import { sessionCookie } from "../auth/config"
import { requireStaff } from "../require-staff"
import {
  parseManagedTelloyaServices,
  type ManagedTelloyaService,
} from "./managed-service-counts"

export type { ManagedTelloyaService }

export async function loadManagedTelloyaServices(): Promise<ManagedTelloyaService[] | null> {
  await requireStaff()
  const token = (await cookies()).get(sessionCookie)?.value
  if (!token) redirect("/login")
  const result = await backend().rpc<unknown>("admin_telloya_managed_services_v1", { p_token: tokenHash(token) })
  if (result === null) redirect("/login")
  return parseManagedTelloyaServices(result)
}
