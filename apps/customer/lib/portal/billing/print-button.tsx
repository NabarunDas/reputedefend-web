"use client"

/** Client print control for on-screen billing documents. */
export function BillingPrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button
      type="button"
      className="portal-button secondary"
      onClick={() => {
        window.print()
      }}
    >
      {label}
    </button>
  )
}
