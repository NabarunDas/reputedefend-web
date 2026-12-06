# Design system

The Admin shell keeps the ProfileRelaunch palette already in `apps/admin/app/globals.css`.

| Token | Use |
| --- | --- |
| `--forest` | Sidebar, current case section, account mark |
| `--green` | Primary buttons and the current sidebar destination |
| `--lime` | Sidebar accent and focus on the forest background |
| `--paper` | Page background |
| `--surface` | Cards, tables, forms |

## Shell

- Forest sidebar, light workspace.
- Workspace selector: Business overview, ProfileRelaunch, Relaunch Guard, Telloya.
- The sidebar lists every business line. The selected line stays expanded. Shared groups that contain the current page stay open. Other shared groups are disclosures. The desktop sidebar can collapse to an icon rail.
- Breadcrumb, search, DEV badge outside production, account sign-out.
- One skip link to `#main-content`.
- Below 900px the sidebar is a drawer. Escape and Tab stay inside it while it is open.

## Page patterns

- `kpi-grid` and `lob-card` for a small number of reported figures.
- `section-nav` for sections of one record.
- `setup-journey` for one Telloya customer: the stage list, then the current step.
- `link-index` for Finance, Inbox and Administration.
- Tables stay in a labelled `table-scroll` region with a tab stop.

## What the pages avoid

Nineteen equal metric cards, a second primary button beside the recorded next action, and every setup form on one row. Technical stage names stay inside the case planning disclosure.

## Type

The shell uses Avenir Next, then Segoe UI, then the generic sans-serif. No webfont is loaded.

## Synthetic preview

`/workspace/preview` renders the same components with invented names. Production returns not found, and the proxy only allows the preview outside production.
