import { PageHeading, StatePanel } from "@/components/portal-ui"
import { presentCase } from "@/lib/portal/cases/model"
import type { CustomerCasePage } from "@/lib/portal/cases/parse"

const SETUP_LABELS = new Set([
  "Accept your service agreement",
  "Confirm case-management permission",
])

export function PermissionsUnavailable() {
  return (
    <div className="portal-dashboard">
      <StatePanel title="Permissions">
        <h2>We couldn&apos;t load your permissions</h2>
        <p>Refresh the page and try again. If the problem continues, contact ProfileRelaunch.</p>
      </StatePanel>
    </div>
  )
}

export function PermissionsView({ page }: { page: CustomerCasePage }) {
  const cases = page.cases.map(presentCase)
  const outstanding = cases.filter(item => item.attention.some(step => SETUP_LABELS.has(step.label)))
  const shown = outstanding.length > 0 ? outstanding : cases
  return (
    <div className="portal-dashboard">
      <PageHeading
        context="Recovery & Review Support"
        title="Permissions"
        lede="Quotation acceptance is not case-management permission, Google Manager access, or service activation. Outstanding authorisation stays here."
      />
      {shown.length === 0 ? (
        <p className="state-panel">There are no active cases that need a permission from you.</p>
      ) : (
        <ul className="case-list">
          {shown.map(item => {
            const setup = item.attention.filter(step => SETUP_LABELS.has(step.label) || step.href?.endsWith("/service"))
            return (
              <li key={item.reference}>
                <article className="case-summary">
                  <h2>{item.businessName}</h2>
                  <p className="case-ref">{item.reference}{item.serviceLabel ? ` · ${item.serviceLabel}` : ""}</p>
                  {setup.length > 0 ? (
                    <ul>
                      {setup.map(step => (
                        <li key={step.label}>
                          {step.href ? <a href={step.href}>{step.label}</a> : step.label}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>
                      <a href={`/portal/cases/${item.reference}/service`}>Open service and permissions for {item.reference}</a>
                    </p>
                  )}
                </article>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
