import { notFound } from "next/navigation"
import { AccountView } from "../account-view"

export const metadata = { title: "Account visual" }

/** Development-only Account layout. It does not read a session. */
export default function AccountVisualPage() {
  if (process.env.NODE_ENV === "production") notFound()
  return (
    <>
      <p className="ty-fine">Sample for layout review. Not a customer record.</p>
      <AccountView account={{
        name: "Alex Owner",
        email: "alex.owner@abc.example",
        phone: "07700 900123",
        emailVerified: true,
        phoneVerified: false,
      }} />
    </>
  )
}
