export type IdentityKind = "logo" | "name-card"

export type LogoProvenance = {
  file: string
  sourceName: string
  sourceUrl: string
  retrieved: string
  copyright: string
  trademarkOwner: string
  usage: string
}

export type ProviderIdentity = {
  slug: string
  kind: IdentityKind
  /** Public path for a licensed official mark. Absent on name-cards. */
  src?: string
  provenance?: LogoProvenance
}

const RETRIEVED = "2026-12-12"

const nominative =
  "Copyright-ineligible official mark (PD-textlogo). Used unmodified to identify this operator in an independent forwarding guide. The mark remains a trademark of its owner. Telloya is not affiliated with, endorsed by or sponsored by that owner."

function logo(
  slug: string,
  file: string,
  provenance: Omit<LogoProvenance, "file">,
): ProviderIdentity {
  return {
    slug,
    kind: "logo",
    src: `/call-forwarding/providers/${file}`,
    provenance: { file, ...provenance },
  }
}

function nameCard(slug: string): ProviderIdentity {
  return { slug, kind: "name-card" }
}

/** Closed set: every published guide has either a documented official mark or a name-card. */
export const providerIdentities: readonly ProviderIdentity[] = [
  logo("ee", "ee.svg", {
    sourceName: "Wikimedia Commons — File:EE logo.svg, credited to ee.co.uk",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:EE_logo.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "EE Limited / BT Group",
    usage: nominative,
  }),
  logo("o2", "o2.svg", {
    sourceName: "Telefónica Brand Factory via Wikimedia Commons — File:O2.svg",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:O2.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Telefónica / O2",
    usage: nominative,
  }),
  logo("vodafone", "vodafone.svg", {
    sourceName: "Wikimedia Commons — File:Vodafone logo 2017.svg, credited to vodafone.com",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Vodafone_logo_2017.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Vodafone Group",
    usage: nominative,
  }),
  logo("three", "three.svg", {
    sourceName: "Official Three UK header mark on three.co.uk",
    sourceUrl: "https://www.three.co.uk/content/dam/threedigital/static-files/components/header/three-logo.svg",
    retrieved: RETRIEVED,
    copyright: "Official published website artwork, used unmodified",
    trademarkOwner: "Hutchison 3G UK Limited",
    usage: "Official site artwork used unmodified to identify Three in an independent forwarding guide. Telloya is not affiliated with Three.",
  }),
  logo("giffgaff", "giffgaff.svg", {
    sourceName: "giffgaff design system logo download",
    sourceUrl: "https://www.giffgaff.design/brand/logo/gg-logo.svg",
    retrieved: RETRIEVED,
    copyright: "Official brand-system download; used unmodified",
    trademarkOwner: "giffgaff Ltd / Virgin Media O2",
    usage: "Downloaded from giffgaff's published brand site. Used unmodified with the required clear space. Telloya is not affiliated with giffgaff.",
  }),
  nameCard("smarty"),
  logo("tesco-mobile", "tesco-mobile.svg", {
    sourceName: "Wikimedia Commons — File:Tesco 2016 logo.svg, credited to tesco.com",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Tesco_2016_logo.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Tesco plc",
    usage: nominative,
  }),
  nameCard("sky-mobile"),
  nameCard("id-mobile"),
  nameCard("voxi"),
  logo("talkmobile", "talkmobile.svg", {
    sourceName: "Wikimedia Commons — File:Talkmobile logo.svg, credited to talkmobile.co.uk",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Talkmobile_logo.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Talkmobile / Vodafone UK",
    usage: nominative,
  }),
  nameCard("asda-mobile"),
  nameCard("lebara"),
  logo("lyca-mobile", "lyca-mobile.svg", {
    sourceName: "Wikimedia Commons — File:Lycamobile.svg, credited to an official Lycamobile PDF",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Lycamobile.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Lycamobile",
    usage: nominative,
  }),
  nameCard("utility-warehouse"),
  logo("bt-digital-voice", "bt.svg", {
    sourceName: "Wikimedia Commons — File:BT logo 2019.svg, credited to BT Group annual report",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:BT_logo_2019.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "BT Group",
    usage: nominative,
  }),
  logo("bt-business", "bt.svg", {
    sourceName: "Wikimedia Commons — File:BT logo 2019.svg, credited to BT Group annual report",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:BT_logo_2019.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "BT Group",
    usage: nominative,
  }),
  nameCard("virgin-media"),
  nameCard("eight-x-eight"),
  nameCard("gamma"),
  logo("3cx", "3cx.svg", {
    sourceName: "Wikimedia Commons — File:3CX logo.svg, based on official 3CX PDF artwork",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:3CX_logo.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "3CX",
    usage: nominative,
  }),
  nameCard("iphone"),
  logo("android", "android.svg", {
    sourceName: "Wikimedia Commons — File:Android robot.svg (Google Android robot)",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Android_robot.svg",
    retrieved: RETRIEVED,
    copyright: "Creative Commons Attribution 3.0 Unported",
    trademarkOwner: "Google LLC",
    usage: "The Android robot is reproduced from work created and shared by Google and used according to terms described in the Creative Commons 3.0 Attribution License. Android is a trademark of Google LLC. The Android wordmark is not used.",
  }),
  logo("orange", "orange.svg", {
    sourceName: "Wikimedia Commons — File:Orange logo.svg, credited to orange.com brand site",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Orange_logo.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Orange S.A.",
    usage: nominative,
  }),
  logo("t-mobile", "t-mobile.svg", {
    sourceName: "Wikimedia Commons — File:T-Mobile logo 2022.svg, credited to cdn.tmobile.com",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:T-Mobile_logo_2022.svg",
    retrieved: RETRIEVED,
    copyright: "Public domain (PD-textlogo)",
    trademarkOwner: "Deutsche Telekom / T-Mobile",
    usage: nominative,
  }),
  nameCard("virgin-mobile"),
]

const identityBySlug = new Map(providerIdentities.map((item) => [item.slug, item]))

export function getProviderIdentity(slug: string): ProviderIdentity {
  return identityBySlug.get(slug) ?? nameCard(slug)
}

export const trademarkDisclaimer =
  "Operator names and logos are trademarks of their respective owners. Telloya is independent and is not affiliated with, endorsed by or sponsored by those operators. Marks are shown only to identify the published guide for that network. The Android robot is reproduced from work created and shared by Google and used according to terms described in the Creative Commons 3.0 Attribution License. Android is a trademark of Google LLC. Where an official mark could not be used under documented terms, the operator is shown by name only."
