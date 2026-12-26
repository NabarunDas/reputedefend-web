import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const OUT = "/opt/cursor/artifacts/profilerelaunch-recovery-previews"
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8")

function page(title: string, width: number, body: string, zoom = 1) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — ${width}px</title>
<style>${css}</style>
<style>
  html, body { margin: 0; background: #f7f8f3; }
  .preview-frame { width: ${width}px; margin: 0 auto; zoom: ${zoom}; padding: 1.5rem; }
</style>
</head>
<body>
<div class="preview-frame">${body}</div>
</body>
</html>`
}

const evidence = `
<section class="panel" aria-labelledby="open-evidence-requests">
  <h2 id="open-evidence-requests">Open evidence requests</h2>
  <article class="evidence-request">
    <h3>Shop licence</h3>
    <p class="evidence-status">Open. A file has been received and is waiting for review.</p>
    <p><strong>Now:</strong> Review the uploaded file. A clean malware scan is not acceptance.</p>
    <p class="muted">A clean malware scan is not acceptance. Accepting a file does not fulfil the request. Fulfilment is a separate command.</p>
    <p>Please upload the current shop licence for Harbour Bakery, High Street.</p>
    <section class="evidence-document">
      <h4>Shop licence</h4>
      <p class="muted">Evidence request: Shop licence</p>
      <article class="evidence-version">
        <p class="evidence-filename"><strong>Version 1</strong> · shop-licence.pdf</p>
        <p class="muted">PDF · 1.0 MB · uploaded 8 October 2026</p>
        <p class="evidence-status">Waiting for Admin review.</p>
        <p>Customer submitted. This file still goes through the security scan, file validation and Admin review.</p>
        <details open>
          <summary>Processing stages</summary>
          <ol class="evidence-pipeline">
            <li><span>Upload</span><span>Done.</span></li>
            <li><span>Security scan</span><span>Done. No threats found.</span></li>
            <li><span>File validation</span><span>Done.</span></li>
            <li><span>Admin review</span><span>Outstanding.</span></li>
          </ol>
        </details>
      </article>
    </section>
  </article>
</section>
<section class="panel">
  <h2>Prepared pack</h2>
  <ol class="pack-stage-strip" aria-label="Pack stages">
    <li class="is-done">Prepare draft</li>
    <li class="is-current" aria-current="step">Internal approval</li>
    <li>Customer publication</li>
  </ol>
  <p class="pack-status">Approved internally. Not yet published to the customer.</p>
  <p>Approval does not publish. Publication does not submit to Google.</p>
</section>
`

describe("Admin Recovery visual previews", () => {
  it("writes evidence and pack-builder HTML at the review viewports", () => {
    mkdirSync(OUT, { recursive: true })
    expect(evidence).toContain("Internal approval")
    expect(evidence).toContain("Customer publication")
    for (const width of [320, 390, 768, 1024, 1440]) {
      writeFileSync(`${OUT}/admin-evidence-${width}.html`, page("admin-evidence", width, evidence))
      writeFileSync(`${OUT}/admin-evidence-${width}-zoom200.html`, page("admin-evidence", width, evidence, 2))
    }
  })
})
