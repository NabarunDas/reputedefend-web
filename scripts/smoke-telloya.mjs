import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"
import { fileURLToPath } from "node:url"
import { createRequire } from "node:module"
import { execSync } from "node:child_process"
import {
  DELETION_NOT_OPERATING_MARKER,
  LEGAL_DRAFT_MARKER,
  PROCESSOR_TRANSFER_UNVERIFIED_MARKER,
  launchedLegalPublicationReadyFromText,
} from "../apps/telloya/lib/legal-publication-gate.mjs"

const require = createRequire(import.meta.url)
const port = 4323
const origin = `http://127.0.0.1:${port}`
const telloyaDir = fileURLToPath(new URL("../apps/telloya", import.meta.url))

function assertMarketingPolicy(csp) {
  assert.match(csp, /default-src 'self'/)
  assert.match(csp, /script-src 'self' 'unsafe-inline'/)
  assert.match(csp, /script-src-attr 'none'/)
  assert.match(csp, /style-src 'self' 'unsafe-inline'/)
  assert.match(csp, /img-src 'self' data:/)
  assert.match(csp, /font-src 'self'/)
  assert.match(csp, /frame-src https:\/\/customer-k6b36ti9xjcfwdlg\.cloudflarestream\.com https:\/\/challenges\.cloudflare\.com(?:;|$)/)
  assert.match(csp, /script-src[^;]* https:\/\/challenges\.cloudflare\.com/)
  assert.match(csp, /connect-src[^;]* https:\/\/challenges\.cloudflare\.com/)
  assert.doesNotMatch(csp, /frame-src[^;]*(?:'none'|\*|youtube|vimeo|videodelivery)/)
  assert.doesNotMatch(csp, /\*\.cloudflare\.com/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(csp, /base-uri 'self'/)
  assert.match(csp, /object-src 'none'/)
  assert.match(csp, /form-action 'self'/)
}

function launchedLegalPublicationReady({ privacyHtml, termsHtml }) {
  return launchedLegalPublicationReadyFromText(`${privacyHtml}\n${termsHtml}`)
}

async function testLaunchState({ vercelEnv, launched, description }) {
  console.log(`Building Telloya with VERCEL_ENV=${vercelEnv} TELLOYA_LAUNCHED=${launched ? "true" : "false"}...`)
  
  // Rebuild with the correct environment variable. Next.js may abort the first
  // build with SecurityFatalError to surface an upgrade nudge; retry once.
  const buildEnv = {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    VERCEL_ENV: vercelEnv,
    TELLOYA_LAUNCHED: launched ? "true" : "false",
  }
  let lastError = null
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      execSync("npm run build", {
        cwd: telloyaDir,
        stdio: "inherit",
        env: buildEnv,
      })
      lastError = null
      break
    } catch (error) {
      lastError = error
      if (attempt === 1) {
        console.warn("Telloya build failed once; retrying after Next.js security nudge.")
      }
    }
  }
  if (lastError) {
    throw new Error(`Build failed: ${lastError.message}`)
  }

  const server = spawn(
    process.execPath,
    [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: telloyaDir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        VERCEL_ENV: vercelEnv,
        TELLOYA_LAUNCHED: launched ? "true" : "false",
      },
    }
  )

  let serverLog = ""
  server.stdout.on("data", (chunk) => {
    serverLog += chunk
  })
  server.stderr.on("data", (chunk) => {
    serverLog += chunk
  })

  try {
    let ready = false
    for (let attempt = 0; attempt < 60; attempt++) {
      if (server.exitCode !== null) throw new Error(`Telloya server exited: ${serverLog}`)
      try {
        ready = (await fetch(`${origin}/`)).status === 200
      } catch {
        /* Wait for startup. */
      }
      if (ready) break
      await delay(250)
    }
    assert.ok(ready, `Telloya production server did not become ready\n${serverLog}`)

    const missing = await fetch(`${origin}/no-such-telloya-page`, { redirect: "manual" })
    assert.equal(missing.status, 404, "/no-such-telloya-page")

    const privacyProbe = await (await fetch(`${origin}/privacy`)).text()
    const termsProbe = await (await fetch(`${origin}/terms`)).text()
    const legalReady = launchedLegalPublicationReady({ privacyHtml: privacyProbe, termsHtml: termsProbe })
    const flagLaunched = vercelEnv === "production" && launched
    const publicLaunch = flagLaunched && legalReady
    if (flagLaunched && !legalReady) {
      console.log("TELLOYA_LAUNCHED=true with unresolved publication blockers: indexing stays closed (fail-closed).")
    }

    function assertSharedFooterSocial(content, path) {
      assert.match(content, /Follow Telloya/, `${path} should include Follow Telloya`)
      assert.match(content, /youtube\.com\/@TelloyaUK/, `${path} should link YouTube`)
      assert.match(content, /facebook\.com\/TelloyaUK/, `${path} should link Facebook`)
      assert.match(content, /linkedin\.com\/company\/telloyauk/, `${path} should link LinkedIn`)
      assert.match(content, /x\.com\/TelloyaUK/, `${path} should link X`)
      assert.match(content, /Telloya on YouTube \(opens in a new tab\)/, `${path} should name YouTube accessibly`)
      assert.doesNotMatch(content, /instagram\.com/i, `${path} production footer must omit Instagram`)
      assert.doesNotMatch(content, /tiktok/i, `${path} must not mention TikTok`)
      assert.match(content, /target="_blank"/, `${path} social links open in a new tab`)
      assert.match(content, /rel="noopener noreferrer"/, `${path} social links must be noopener`)
    }

    // Test homepage, robots.txt, and sitemap
    for (const path of ["/", "/how-it-works", "/features", "/industries", "/pricing", "/demo", "/enquire", "/cookies", "/privacy", "/terms", "/relaunch-guard", "/call-forwarding", "/robots.txt", "/sitemap.xml"]) {
      const response = await fetch(`${origin}${path}`, { redirect: "manual" })
      assert.equal(response.headers.get("content-security-policy-report-only"), null, path)
      const csp = response.headers.get("content-security-policy") ?? ""
      assert.ok(csp, path)
      assertMarketingPolicy(csp)
      assert.equal(response.headers.get("x-frame-options"), "DENY", path)
      assert.equal(response.headers.get("x-content-type-options"), "nosniff", path)

      // Check X-Robots-Tag based on launch state. Preview, unlaunched production,
      // and launched-flag builds that still carry publication blockers stay noindex.
      const robotsTag = response.headers.get("x-robots-tag") ?? ""
      if (publicLaunch) {
        assert.equal(robotsTag, "all", `${path} should have X-Robots-Tag: all when launched`)
      } else {
        assert.match(robotsTag, /noindex/, `${path} should have noindex when not a public launch`)
      }

      assert.equal(response.status, 200, path)
      const content = await response.text()

      if (!path.endsWith(".txt") && !path.endsWith(".xml")) {
        assertSharedFooterSocial(content, path)
      }

      if (path === "/") {
        assert.match(content, /_next\/static\//, path)
        assert.match(content, /Telloya/, path)
        assert.match(content, /Experience Telloya answering calls for your business/)
        assert.match(content, /\/enquire\?intent=personalised-demo/)
        assert.match(content, /Request a personalised demo/)
        assert.match(content, /Watch the demo/)
        assert.match(content, /020 7946 0123/)
        assert.match(content, /Illustrative example — not a live dashboard/)
        assert.doesNotMatch(content, /The display is an illustrative example/)
        assert.doesNotMatch(content, /\+1 \(555\)/)
        assert.doesNotMatch(content, /Create follow-up/)
        assert.match(content, /Don(?:'|&#0?39;|&#x27;)t Let Missed Calls/, "Homepage should have hero headline")
        assert.match(content, /Cost You Customers/, "Homepage should have headline emphasis")
        assert.doesNotMatch(content, /Never Misses a Call/, "Homepage should not use the retired absolute claim")
        assert.match(content, /ProfileRelaunch Ltd/, path)
        assert.match(content, /17520826/, "Should include company registration number")
        assert.doesNotMatch(content, /ensures no opportunity is missed/, "Should not use absolute claims")
        
        if (publicLaunch) {
          assert.doesNotMatch(content, /noindex/, "Should not have noindex meta when launched")
        } else {
          assert.match(content, /noindex/, "Should have noindex meta when not a public launch")
        }

        assert.match(content, /application\/ld\+json/, "Homepage should include Organization JSON-LD")
        assert.match(content, /"sameAs"/, "Organization JSON-LD should include sameAs")
        assert.match(content, /https:\/\/www\.youtube\.com\/@TelloyaUK/)
        assert.match(content, /https:\/\/www\.facebook\.com\/TelloyaUK/)
        assert.match(content, /https:\/\/www\.linkedin\.com\/company\/telloyauk\//)
        assert.match(content, /https:\/\/x\.com\/TelloyaUK/)
        assert.doesNotMatch(content, /instagram/i, "sameAs must omit unconfirmed Instagram")
      }

      if (path === "/enquire") {
        assert.match(content, /Enquire about Telloya|Request a personalised demonstration/)
        // Public intake stays gated (TELLOYA_ENQUIRY_ENABLED default off). Smoke
        // must see the prelaunch panel, not a live form posting to the API.
        assert.match(content, /Online enquiry submission is being prepared/)
        assert.match(content, /contact@profilerelaunch\.com/)
        assert.doesNotMatch(content, /\/api\/telloya\/enquiry/)
        assert.doesNotMatch(content, /stripe|checkout|appointment is confirmed/i)
      }

      if (path === "/demo") {
        assert.match(content, /Fictional browser-only walkthrough/)
        assert.match(content, /Illustrative demonstration featuring fictional characters and enquiries/)
        assert.match(content, /See how Telloya works/)
        assert.match(content, /Explore Pricing/)
        assert.match(content, /Experience Telloya answering calls for your business/)
        assert.match(content, /We'll contact you with a suitable time and our demonstration number/)
        assert.match(content, /Request a personalised demo/)
        assert.match(content, /\/enquire\?intent=personalised-demo/)
        assert.doesNotMatch(content, /\bfree demo\b/i)
        assert.match(content, /Enquire about Telloya/)
        assert.doesNotMatch(content, /See whether Telloya fits the way you work/)
        assert.match(content, /Hartley Plumbing/)
        assert.match(content, /See Telloya in Action/)
        assert.doesNotMatch(content, /Retell|Twilio|Stripe/)
      }

      if (path === "/privacy") {
        assert.doesNotMatch(content, /Draft for legal review/)
        assert.match(content, /applies to this marketing website only/)
        assert.doesNotMatch(content, /solicitor's certification/)
        assert.match(content, /Automatic deletion after 90 days is not operating/)
        assert.match(content, /This notice does not certify signed processor contracts or a completed international-transfer assessment/)
        assert.match(content, /If you are a sole trader or an individual/)
        assert.match(content, /on behalf of a company or other organisation/)
        assert.match(content, /Article 6\(1\)\(b\)/)
        assert.match(content, /Article 6\(1\)\(f\)/)
        assert.match(content, /Basic Attributes Only/)
        assert.match(content, /full call recordings and transcripts are not retained in its normal call history/)
        assert.match(content, /https:\/\/www\.retellai\.com\/legal\/privacy-policy/)
        assert.match(content, /https:\/\/www\.retellai\.com\/legal\/terms-of-service/)
        assert.doesNotMatch(content, /has not been verified|contractual opt-out|10 minutes|we do not record|recordings are not kept|this notice confirms that calls are not recorded/i)
        assert.match(content, /Supabase/)
        assert.match(content, /Resend/)
        assert.match(content, /Vercel/)
        assert.match(content, /Cloudflare Stream/)
      }

      if (path === "/cookies") {
        assert.match(content, /telloya:analytics-consent:v1/)
        assert.match(content, /Your choice also updates in other open tabs of this website/)
        assert.doesNotMatch(content, /solicitor's certification/)
        assert.match(content, /paid-service agreement/)
        assert.match(content, /href="\/privacy"/)
        assert.doesNotMatch(content, /Draft for legal review/)
      }

      if (path === "/terms") {
        assert.doesNotMatch(content, /Draft for legal review/)
        assert.match(content, /applies to this marketing website only/)
        assert.doesNotMatch(content, /solicitor's certification/)
        assert.match(content, /VAT is not charged on the published prices/)
        assert.match(content, /does not confirm a demonstration appointment/)
        assert.match(content, /not the agreement for a paid Telloya subscription/)
        assert.match(content, /Governing law, jurisdiction, liability and service credits are not set out/)
        assert.doesNotMatch(content, /VAT-exempt|courts of|liability cap|service credit of/i)
      }

      if (path === "/industries") {
        assert.match(content, /Illustrative example/)
        assert.match(content, /Leaking kitchen tap/)
        assert.match(content, /Heating repair enquiry/)
        assert.match(content, /Additional sockets/)
        assert.match(content, /Routine tenant repair/)
        assert.match(content, /not a real customer conversation or a testimonial/)
        assert.match(content, /\/enquire\?intent=personalised-demo/)
        assert.match(content, /Enquire now/)
        assert.doesNotMatch(content, /customers say|read our testimonials|success stories/i)
      }

      if (path === "/robots.txt") {
        if (publicLaunch) {
          assert.match(content, /Allow: \//, "Launched robots.txt should allow")
          assert.doesNotMatch(content, /Disallow: \//, "Launched robots.txt should not disallow all")
        } else {
          assert.match(content, /Disallow: \//, "Pre-launch robots.txt should disallow all")
        }
      }

      if (path === "/sitemap.xml") {
        if (publicLaunch) {
          assert.match(content, /<url>/, "Launched sitemap should contain URLs")
          assert.match(content, /telloya\.com/, "Launched sitemap should contain domain")
          assert.match(content, /telloya\.com\/demo/, "Launched sitemap should list the illustrative demo")
          assert.match(content, /telloya\.com\/enquire/, "Launched sitemap should list enquire")
        } else {
          assert.doesNotMatch(content, /<url>/, "Pre-launch sitemap should not contain URLs")
        }
      }
    }

    assert.equal(legalReady, launchedLegalPublicationReady({ privacyHtml: privacyProbe, termsHtml: termsProbe }))
    if (!legalReady) {
      assert.equal(privacyProbe.includes(LEGAL_DRAFT_MARKER), false)
      assert.equal(termsProbe.includes(LEGAL_DRAFT_MARKER), false)
      assert.equal(privacyProbe.includes(DELETION_NOT_OPERATING_MARKER), true)
      assert.equal(privacyProbe.includes(PROCESSOR_TRANSFER_UNVERIFIED_MARKER), true)
      assert.equal(publicLaunch, false, "Unresolved publication blockers must fail-close a public launch")
    } else {
      assert.equal(privacyProbe.includes(LEGAL_DRAFT_MARKER), false)
      assert.equal(termsProbe.includes(LEGAL_DRAFT_MARKER), false)
      assert.equal(privacyProbe.includes(DELETION_NOT_OPERATING_MARKER), false)
      assert.equal(privacyProbe.includes(PROCESSOR_TRANSFER_UNVERIFIED_MARKER), false)
      if (flagLaunched) {
        assert.equal(publicLaunch, true, "Approved notices plus TELLOYA_LAUNCHED must open indexing")
      }
    }

    console.log(`Telloya HTTP smoke checks passed (${description})`)
  } finally {
    server.kill("SIGTERM")
    await once(server, "exit")
  }
}

await testLaunchState({
  vercelEnv: "production",
  launched: false,
  description: "pre-launch state: TELLOYA_LAUNCHED=false",
})
await testLaunchState({
  vercelEnv: "production",
  launched: true,
  description: "TELLOYA_LAUNCHED=true fail-closed while publication blockers remain",
})
