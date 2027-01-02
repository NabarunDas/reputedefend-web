import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { findMigration, manifestVersions, migrationHead, pendingMigrations } from "./manifest"

const root = new URL("../../../../", import.meta.url)

const recovered = [
  {
    version: "20261016175917",
    filename: "20261016175917_admin_journey_02_dev_intake_review_screening_v1.sql",
    sha256: "147c2475b5ed2b596191b5c7d8c9b124995dc056da9b5a528639c70a943c7382",
    bytes: 11802,
    chars: 11802,
    containsDataChange: false,
    document: "docs/admin/proposed-admin-journey-02.sql",
    equality: "normalized",
  },
  {
    version: "20261017111446",
    filename: "20261017111446_admin_journey_03b_evidence_draft_wording_dev_v1.sql",
    sha256: "a35e909f07ad535b5a5a46fe9278d85f99883ca51a3ed89df798f0d734c6b444",
    bytes: 10491,
    chars: 10491,
    containsDataChange: false,
    document: "docs/admin/20261016233000_admin_journey_evidence_draft_wording_v1.sql",
    equality: "bytes",
  },
  {
    version: "20261017113702",
    filename: "20261017113702_get_help_legacy_country_match_dev_v1.sql",
    sha256: "1bba4beca6371a30e3bae5e07e1fed5d8c55fd02fdd34ae4eb949af5d84ca1f3",
    bytes: 12909,
    chars: 12909,
    containsDataChange: false,
    document: "docs/customer/proposed-intake-country-key-v1.sql",
    equality: "normalized",
  },
  {
    version: "20261017145801",
    filename: "20261017145801_admin_journey_03c_customer_templates_v2_draft_dev.sql",
    sha256: "27fd47e35aa3ffd514b1db495eda57c9459bf0ece5b7ed403f4599698cf8bb5d",
    bytes: 2690,
    chars: 2686,
    containsDataChange: true,
    document: "docs/admin/20261017143000_admin_journey_communication_templates_v2.sql",
    equality: "bytes",
  },
  {
    version: "20261017210826",
    filename: "20261017210826_comms_brand_evidence_request_v3_dev.sql",
    sha256: "0ad8b518b98836de804978c53f5beba90a8b12a9481787723ee8b9dd02b216a5",
    bytes: 34443,
    chars: 34433,
    containsDataChange: true,
    document: "docs/admin/20261017170000_comms_brand_evidence_request_v3.sql",
    equality: "bytes",
  },
  {
    version: "20261017215625",
    filename: "20261017215625_admin_template_full_body_preview_dev_v1.sql",
    sha256: "498937cfdf285e21d510269640eedf4e0851e15449c41b81e7816d0310e5f689",
    bytes: 1244,
    chars: 1244,
    containsDataChange: false,
    document: "docs/admin/proposed-admin-template-full-preview-v1.sql",
    equality: "bytes",
  },
  {
    version: "20261019163645",
    filename: "20261019163645_admin_journey_05_assessment_dev_v1.sql",
    sha256: "59cf85ef08606b940c2387a84b6bb8ba0a823769f605096b7bb7b055c7618c7c",
    bytes: 20283,
    chars: 20283,
    containsDataChange: false,
    document: "docs/admin/proposed-admin-journey-05-assessment.sql",
    equality: "normalized",
  },
] as const

function read(path: string): string {
  return readFileSync(new URL(path, root), "utf8")
}

/** Drop SQL comments, then whitespace. This is a review comparison, not a byte identity. */
function normalized(sql: string): string {
  return sql
    .split("\n")
    .filter(line => !line.trim().startsWith("--"))
    .map(line => line.replace(/--.*$/, ""))
    .join("\n")
    .replace(/\s+/g, "")
}

describe("DEV-HISTORY-01 recovered statements", () => {
  it("locks the seven applied statements and recognises DEV-applied Step 10B", () => {
    expect(pendingMigrations().map(entry => entry.version)).toEqual(["20270102160000"])
    expect(findMigration("20261106200000_admin_commercial_initiate_agent_test_call_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261106120000_admin_commercial_verify_agent_test_call_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(findMigration("20261106140000_telloya_standard_location_cap_v1.sql")).toMatchObject({
      appliedToDev: true,
      containsDataChange: false,
      safeToReplay: false,
    })
    expect(manifestVersions().at(-1)).toBe(migrationHead.version)
    expect(manifestVersions().at(-2)).toBe("20270102140000")
    expect(manifestVersions().at(-3)).toBe("20270102120000")
    expect(manifestVersions().at(-4)).toBe("20270101200000")
    expect(manifestVersions().at(-5)).toBe("20270101180000")
    expect(manifestVersions().at(-6)).toBe("20261231230000")
    expect(manifestVersions().at(-7)).toBe("20261231120000")
    expect(manifestVersions().at(-8)).toBe("20261230120000")
    expect(manifestVersions().at(-9)).toBe("20261228140000")
    expect(manifestVersions().at(-10)).toBe("20261228120000")
    expect(manifestVersions().at(-11)).toBe("20261227160000")
    expect(manifestVersions().at(-12)).toBe("20261227140000")
    expect(manifestVersions().at(-13)).toBe("20261227120000")
    expect(manifestVersions().at(-14)).toBe("20261226230000")
    expect(manifestVersions().at(-15)).toBe("20261226220000")
    expect(manifestVersions().at(-16)).toBe("20261226200000")
    expect(manifestVersions().at(-17)).toBe("20261226180000")
    expect(manifestVersions().at(-18)).toBe("20261226010000")
    expect(manifestVersions().at(-19)).toBe("20261225240000")
    expect(manifestVersions().at(-20)).toBe("20261225220000")
    expect(manifestVersions().at(-21)).toBe("20261225200000")
    expect(manifestVersions().at(-22)).toBe("20261225180000")
    expect(manifestVersions().at(-23)).toBe("20261225160000")
    expect(manifestVersions().at(-24)).toBe("20261225140000")
    expect(manifestVersions().at(-25)).toBe("20261225120000")
    expect(manifestVersions().at(-26)).toBe("20261224200000")
    expect(manifestVersions().at(-27)).toBe("20261224180000")
    expect(manifestVersions().at(-28)).toBe("20261224120000")
    expect(manifestVersions().at(-29)).toBe("20261223210000")
    expect(manifestVersions().at(-30)).toBe("20261223200000")
    expect(manifestVersions().at(-31)).toBe("20261223180000")
    expect(manifestVersions().at(-32)).toBe("20261223140000")
    expect(manifestVersions().at(-33)).toBe("20261223120000")
    expect(manifestVersions().at(-34)).toBe("20261222210000")
    expect(manifestVersions().at(-35)).toBe("20261222180000")
    expect(manifestVersions().at(-36)).toBe("20261222120000")
    expect(manifestVersions().at(-37)).toBe("20261221180000")
    expect(manifestVersions().at(-38)).toBe("20261221140000")
    expect(manifestVersions().at(-39)).toBe("20261221120000")
    expect(manifestVersions().at(-40)).toBe("20261220210000")
    expect(manifestVersions().at(-41)).toBe("20261220200000")
    expect(manifestVersions().at(-42)).toBe("20261220190000")
    expect(manifestVersions().at(-43)).toBe("20261220180000")
    expect(manifestVersions().at(-44)).toBe("20261220120000")
    expect(manifestVersions().at(-45)).toBe("20261219180000")
    expect(manifestVersions().at(-46)).toBe("20261218230000")
    expect(manifestVersions().at(-47)).toBe("20261214120000")
    expect(manifestVersions().at(-48)).toBe("20261214000000")
    expect(manifestVersions().at(-49)).toBe("20261213210000")
    expect(manifestVersions().at(-50)).toBe("20261213000000")
    expect(manifestVersions().at(-51)).toBe("20261212230000")
    expect(manifestVersions().at(-52)).toBe("20261212150000")
    expect(manifestVersions().at(-53)).toBe("20261211210000")
    expect(manifestVersions().at(-54)).toBe("20261211160000")
    expect(manifestVersions().at(-55)).toBe("20261210140000")
    expect(manifestVersions().at(-56)).toBe("20261210120000")
    expect(manifestVersions().at(-57)).toBe("20261209160000")
    expect(manifestVersions().at(-58)).toBe("20261209140000")
    expect(manifestVersions().at(-59)).toBe("20261208210000")
    expect(manifestVersions().at(-60)).toBe("20261208180000")
    expect(manifestVersions().at(-61)).toBe("20261208150000")
    expect(manifestVersions().at(-62)).toBe("20261208120000")
    expect(manifestVersions().at(-63)).toBe("20261207180000")
    expect(manifestVersions().at(-64)).toBe("20261207120000")
    expect(manifestVersions().at(-65)).toBe("20261207010000")
    expect(manifestVersions().at(-66)).toBe("20261205010000")
    expect(manifestVersions().at(-67)).toBe("20261204200000")
    expect(manifestVersions().at(-68)).toBe("20261203200000")
    expect(manifestVersions().at(-69)).toBe("20261203180000")
    expect(manifestVersions().at(-70)).toBe("20261203120000")
    expect(manifestVersions().at(-71)).toBe("20261203010000")
    expect(manifestVersions().at(-72)).toBe("20261202200000")
    expect(manifestVersions().at(-73)).toBe("20261202180000")
    expect(manifestVersions().at(-74)).toBe("20261201220000")
    expect(manifestVersions().at(-75)).toBe("20261201120000")
    expect(manifestVersions().at(-76)).toBe("20261130150000")
    expect(manifestVersions().at(-77)).toBe("20261130140000")
    expect(manifestVersions().at(-78)).toBe("20261128140000")
    expect(manifestVersions().at(-79)).toBe("20261128130000")
    expect(manifestVersions().at(-80)).toBe("20261128120000")
    expect(manifestVersions().at(-81)).toBe("20261113120000")
    expect(manifestVersions().at(-82)).toBe("20261112223000")
    expect(manifestVersions().at(-83)).toBe("20261112210000")
    expect(manifestVersions().at(-84)).toBe("20261112180000")
    expect(manifestVersions().at(-85)).toBe("20261112120000")
    expect(manifestVersions().at(-86)).toBe("20261111130000")
    expect(manifestVersions().at(-87)).toBe("20261110170000")
    expect(manifestVersions().at(-88)).toBe("20261107120000")
    expect(manifestVersions().at(-89)).toBe("20261107110000")
    expect(manifestVersions().at(-90)).toBe("20261106200000")
    expect(manifestVersions().at(-91)).toBe("20261106140000")
    expect(manifestVersions().at(-92)).toBe("20261106120000")
    expect(manifestVersions().at(-93)).toBe("20261106003939")
    expect(manifestVersions().at(-94)).toBe("20261105200000")
    expect(manifestVersions().at(-95)).toBe("20261105190000")
    expect(manifestVersions().at(-96)).toBe("20261105180000")
    expect(manifestVersions().at(-97)).toBe("20261105172055")
    expect(manifestVersions().at(-98)).toBe("20261105144256")
    expect(manifestVersions().at(-99)).toBe("20261105130000")
    expect(manifestVersions().at(-100)).toBe("20261105120000")
    expect(manifestVersions().at(-101)).toBe("20261104220000")
    expect(manifestVersions().at(-102)).toBe("20261104190000")
    expect(manifestVersions().at(-103)).toBe("20261103230000")
    expect(manifestVersions().at(-104)).toBe("20261103213000")
    expect(manifestVersions().at(-105)).toBe("20261103200518")
    expect(manifestVersions().at(-106)).toBe("20261103140000")
    expect(manifestVersions().at(-107)).toBe("20261103120000")
    expect(manifestVersions().at(-108)).toBe("20261102200000")
    expect(manifestVersions().at(-109)).toBe("20261102110000")
    expect(manifestVersions().at(-110)).toBe("20261101200000")
    expect(manifestVersions().at(-111)).toBe("20261101190000")
    expect(manifestVersions().at(-112)).toBe("20261101180000")
    expect(manifestVersions().at(-113)).toBe("20261101170000")
    expect(manifestVersions().at(-114)).toBe("20261031160000")
    expect(manifestVersions().at(-115)).toBe("20261031150000")
    expect(manifestVersions().at(-116)).toBe("20261031140000")
    expect(manifestVersions().at(-117)).toBe("20261031120000")
    expect(manifestVersions().at(-118)).toBe("20261030200000")
    expect(manifestVersions().at(-119)).toBe("20261030130000")
    expect(manifestVersions().at(-120)).toBe("20261030120000")
    expect(manifestVersions().at(-121)).toBe("20261029010000")
    expect(manifestVersions().at(-122)).toBe("20261029000000")
    expect(manifestVersions().at(-123)).toBe("20261028223000")
    expect(manifestVersions().at(-124)).toBe("20261028200000")
    expect(manifestVersions().at(-125)).toBe("20261028160000")
    expect(manifestVersions().at(-126)).toBe("20261028120000")
    expect(manifestVersions().at(-127)).toBe("20261027120000")
    expect(manifestVersions().at(-128)).toBe("20261026190000")
    expect(manifestVersions().at(-129)).toBe("20261026180000")
    expect(manifestVersions().at(-130)).toBe("20261026170000")
    expect(manifestVersions().at(-131)).toBe("20261026140000")
    expect(manifestVersions().at(-132)).toBe("20261025163000")
    expect(manifestVersions().at(-133)).toBe("20261025160000")
    expect(manifestVersions().at(-134)).toBe("20261025140000")
    expect(manifestVersions().at(-135)).toBe("20261025020000")
    expect(manifestVersions().at(-136)).toBe("20261024233701")
    expect(manifestVersions().at(-137)).toBe("20261024190832")
    expect(manifestVersions().at(-138)).toBe("20261024085235")
    expect(manifestVersions().at(-139)).toBe("20261023221042")
    expect(manifestVersions().at(-140)).toBe("20261023221028")
    expect(manifestVersions().at(-141)).toBe("20261023144943")
    expect(manifestVersions().at(-142)).toBe("20261023103232")
    expect(manifestVersions().at(-143)).toBe("20261023091735")
    expect(manifestVersions().at(-144)).toBe("20261023000158")
    expect(manifestVersions().at(-145)).toBe("20261022172455")
    expect(manifestVersions().at(-146)).toBe("20261022124813")
    expect(manifestVersions().at(-147)).toBe("20261021214813")
    expect(manifestVersions().at(-148)).toBe("20261021155147")
    expect(manifestVersions().at(-149)).toBe("20261021132018")
    expect(manifestVersions().at(-150)).toBe("20261020210000")
    expect(manifestVersions().at(-151)).toBe("20261020150000")
    expect(manifestVersions().at(-152)).toBe("20261020120000")
    for (const item of recovered) {
      const sql = read(`supabase/migrations/${item.filename}`)
      const bytes = Buffer.byteLength(sql)
      expect(bytes).toBe(item.bytes)
      expect(sql.length).toBe(item.chars)
      expect(createHash("sha256").update(sql).digest("hex")).toBe(item.sha256)
      const entry = findMigration(item.filename)
      expect(entry?.version).toBe(item.version)
      expect(entry?.appliedToDev).toBe(true)
      expect(entry?.safeToReplay).toBe(false)
      expect(entry?.containsDataChange).toBe(item.containsDataChange)
      const document = read(item.document)
      if (item.equality === "bytes") expect(sql).toBe(document)
      else expect(normalized(sql)).toBe(normalized(document))
    }
  })
})
