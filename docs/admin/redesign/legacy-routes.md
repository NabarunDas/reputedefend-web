# Legacy routes

No route was removed. The sidebar highlights the new destination that owns the path.

| Existing route | Current sidebar destination |
| --- | --- |
| `/` | Business overview |
| `/enquiries` | ProfileRelaunch → Enquiries |
| `/cases` and `/cases/[id]` | ProfileRelaunch → Active cases |
| `/cases/[id]/evidence`, `/commercial`, `/communications`, `/journey` | Active cases, with the case section nav |
| `/recovery`, `/recovery/completed` | ProfileRelaunch overview and completed cases |
| `/guard` | Relaunch Guard → Overview |
| `/guard/enquiries`, `/guard/onboarding`, `/guard/businesses` | Relaunch Guard enquiries, onboarding and protected businesses |
| `/guard#guard-enquiries`, `#guard-onboarding`, `#guard-businesses` | The same pages. `/guard` forwards the old hash |
| `/guard/checks`, `/guard/alerts` | Checks and alerts |
| `/telloya`, `/telloya/pipeline`, `/telloya/setup`, `/telloya/services`, `/telloya/calls` | Telloya |
| `/commercial/setup` | Telloya → Customer setup |
| `/commercial/setup?view=queue` | The previous command table |
| `/operations/telloya` | Telloya → Call operations |
| `/commercial`, `/commercial/solicitor-approval` | Finance → Quotes and orders |
| `/commercial?tab=catalogue` | Legacy catalogue URL. Administration → Business configuration is `/administration/catalogue` |
| `/money` | Finance → Overview |
| `/records/client` and other record types | Customers → Customer records |
| `/records/duplicates` | Duplicate review |
| `/documents` | Documents |
| `/communications`, `/conversations` | Inbox |
| `/tasks` | Work queue |
| `/reports` | Reports |
| `/settings`, `/settings/templates` | Administration |
| `/privacy`, `/security`, `/complaints`, `/incidents`, `/activity`, `/operations/jobs` | Administration |
| `/search` | No sidebar destination |

Commands, idempotency keys and permission checks on those pages are the ones they already had.
