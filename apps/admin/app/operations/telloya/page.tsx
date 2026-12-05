import { loadTelloyaOperations } from "@/lib/commercial/telloya-operational-monitor"
import { TelloyaOperationsView } from "./telloya-operations-view"

export const metadata = { title: "Telloya operations" }

export default async function TelloyaOperationsPage() {
  return <TelloyaOperationsView items={await loadTelloyaOperations()} />
}
