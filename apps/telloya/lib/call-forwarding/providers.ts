import {
  CANCEL_ALL_GSM,
  forwardingAction,
  gsmActionSet,
  landlineActivate,
  landlineCancel,
  landlineCheck,
  unpublishedAction,
  vodafonePlus44Activate,
} from "./codes"
import { CALL_FORWARDING_REVIEWED_ON, TELLOYA_NUMBER_PLACEHOLDER, VODAFONE_NATIONAL_PLACEHOLDER, type ForwardingAction, type ProviderGuide } from "./types"

const reviewed = CALL_FORWARDING_REVIEWED_ON
const placeholderNote = `Replace ${TELLOYA_NUMBER_PLACEHOLDER} with the number Telloya allocates to you. Copy the code, then dial it yourself. This page never starts a call.`

function unpublishedSet(reason: string): ForwardingAction[] {
  return (["unanswered", "busy", "unreachable", "all"] as const).map((kind) => unpublishedAction(kind, reason))
}

function landlineSet(notes: Partial<Record<"unanswered" | "busy" | "all", string>> = {}): ForwardingAction[] {
  const kinds = ["unanswered", "busy", "all"] as const
  const actions = kinds.map((kind) =>
    forwardingAction(kind, {
      activate: landlineActivate(kind),
      check: landlineCheck(kind),
      cancel: landlineCancel(kind),
      notes: notes[kind] ?? placeholderNote,
    }),
  )
  return [
    ...actions.filter((action) => action.kind !== "all"),
    unpublishedAction(
      "unreachable",
      "This provider's official landline help does not publish an unreachable-call code. Do not invent one.",
    ),
    ...actions.filter((action) => action.kind === "all"),
  ]
}

function mvnoUnverified(guide: Omit<ProviderGuide, "actions" | "directoryStatus" | "compatibility" | "lastReviewed" | "unsupportedGuidance" | "successorSlug"> & {
  hostSlug: string
}): ProviderGuide {
  const reason = `${guide.name} rides on ${guide.hostNetwork ?? "a host network"}, but Telloya has not verified a current official keypad sequence for this brand. Do not copy ${guide.hostNetwork ?? "host"} codes until ${guide.name} or Telloya confirms them.`
  return {
    ...guide,
    directoryStatus: "active",
    compatibility: "unverified",
    successorSlug: null,
    lastReviewed: reviewed,
    unsupportedGuidance: null,
    relatedSlugs: Array.from(new Set([...guide.relatedSlugs, guide.hostSlug, "iphone", "android"])),
    actions: unpublishedSet(reason),
  }
}

export const providerGuides: readonly ProviderGuide[] = [
  {
    slug: "ee",
    name: "EE",
    category: "mobile",
    serviceType: "UK mobile network",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["ee", "everything everywhere", "bt mobile"],
    summary: "EE Business and the pay-monthly price guide document diverting to another UK number on contract. EE Community Support has said PAYG needs a pay-monthly SIM. Device-guide codes shown with voicemail 222 are not treated as proof that PAYG can forward to Telloya.",
    seoTitle: "EE call forwarding — pay monthly only",
    seoDescription:
      "EE pay-monthly and business call divert, PAYG restriction from EE staff guidance, voicemail 222 examples, and condition-specific cancellation.",
    intro:
      "EE is a UK mobile network. EE Business help describes conditional and unconditional diverts to another UK number, set on the phone. The pay-monthly price guide includes call divert. EE device guides only demonstrate GSM codes using voicemail 222. EE Community Support Team posts from 13 February 2024 state that call forwarding needs a pay-monthly contract SIM.",
    recommendedForTelloya:
      "Pay-monthly and EE Business customers should wait for Telloya's connection-test confirmation, record current *#61# / voicemail behaviour, then set unanswered forwarding. Pay-as-you-go customers should not activate these codes. Do not treat a 222 voicemail example as permission to forward PAYG to Telloya.",
    tariffs: [
      {
        name: "Pay monthly",
        compatibility: "supported",
        notes: "EE's pay-monthly price guide includes call divert. Diverted calls use allowance minutes when the destination would have been included. EE Business documents diverting to another UK number on the handset.",
      },
      {
        name: "Pay as you go",
        compatibility: "unsupported",
        notes: "EE Community Support Team (13 February 2024) said a pay-monthly contract SIM is needed for call forwarding. Device-guide voicemail codes are not evidence that PAYG can divert to Telloya.",
      },
      {
        name: "EE Business",
        compatibility: "supported",
        notes: "EE Business describes conditional and unconditional diverts to another UK number and says they cannot be set remotely by customer service.",
      },
    ],
    actions: gsmActionSet(
      {
        unanswered: `Official device-guide examples use **61*222*20# for voicemail. Substituting a Telloya number is confirmation-required. Seconds in the 222 example must be divisible by 5. Do not use this on PAYG. This page does not offer a copyable Telloya destination.`,
        busy: `Official device-guide examples use **67*222# for voicemail. Substituting a Telloya number is confirmation-required. Not for PAYG. This page does not offer a copyable Telloya destination.`,
        unreachable: `Official device-guide examples use **62*222# for voicemail. Substituting a Telloya number is confirmation-required. Not for PAYG. This page does not offer a copyable Telloya destination.`,
        all: "Official device-guide examples use **21*222# for voicemail. All-call forwarding sends every call away immediately. Not Telloya's missed-call setup. Not for PAYG.",
      },
      {
        unanswered: { confirmationRequired: true, appliesTo: "Pay monthly and EE Business only. Not PAYG." },
        busy: { confirmationRequired: true, appliesTo: "Pay monthly and EE Business only. Not PAYG." },
        unreachable: { confirmationRequired: true, appliesTo: "Pay monthly and EE Business only. Not PAYG." },
        all: { confirmationRequired: true, appliesTo: "Pay monthly and EE Business only. Not PAYG." },
      },
    ),
    voicemail:
      "EE voicemail is 222. Record *#61#, *#67#, *#62# and *#21# before you change anything. Cancel only the condition you set, for example ##61#. Restoring **61*222*20# only sends unanswered calls to voicemail; it does not rebuild any other diverts you had.",
    charges:
      "EE's pay-monthly price guide: call divert is included in allowance where the diverted-to number would ordinarily be included. Standard call rates apply outside allowance. EE Business: diverting to a number not in the plan, such as some 08 numbers, is charged. Confirm how your allocated Telloya number is rated before you activate.",
    troubleshooting: [
      { title: "I am on pay as you go", body: "Stop. EE staff guidance is that forwarding needs a pay-monthly contract SIM. A handset menu or a 222 voicemail code is not a workaround." },
      { title: "The network rejects the code", body: "Dial from the EE contract SIM you want to divert. EE Business says diverts cannot be set by customer service. If Wi-Fi calling blocks the code, use a mobile connection and try again." },
      { title: "Calls still reach 222", body: "Check *#61# and cancel any voicemail-only divert with ##61# before setting unanswered forwarding to Telloya on a supported tariff." },
    ],
    support: [
      { label: "EE Business: manage call diverts", href: "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/" },
      { label: "EE device guide (iPhone 16, divert to voicemail)", href: "https://deviceguides.ee.co.uk/apple/iphone-16-ios-27/calls-contacts-messaging/diverting-calls-to-voicemail/" },
    ],
    sources: [
      { label: "EE Business — How do I set up and manage call diverts?", url: "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/", publisher: "EE", reviewed, kind: "official-help" },
      { label: "EE device guide — Diverting calls to voicemail", url: "https://deviceguides.ee.co.uk/apple/iphone-16-ios-27/calls-contacts-messaging/diverting-calls-to-voicemail/", publisher: "EE", reviewed, kind: "official-help" },
      { label: "EE pay-monthly plan price guide (call divert)", url: "https://ee.co.uk/content/dam/help/terms-and-conditions/price-plans/mobile/_ee-pay-monthly-standard-and-non-standard-price-guide-4th_November_2026.pdf", publisher: "EE", reviewed, kind: "official-help" },
      { label: "EE Community Support Team — Call forwarding (PAYG, 13 February 2024)", url: "https://community.ee.co.uk/t5/Pay-as-you-go/Call-forwarding/td-p/1356584", publisher: "EE Community Support Team", reviewed, published: "2024-02-13", kind: "staff-forum" },
      { label: "EE Community Support Team — Call Forwarding on Pay as You Go Sim", url: "https://community.ee.co.uk/t5/Pay-as-you-go/Call-Forwarding-on-Pay-as-You-Go-Sim/td-p/1370117", publisher: "EE Community Support Team", reviewed, published: "2024-02-13", kind: "staff-forum" },
    ],
    relatedSlugs: ["iphone", "android", "bt-digital-voice", "lyca-mobile", "utility-warehouse"],
    lastReviewed: reviewed,
    setupSteps: [
      "Confirm the SIM is pay monthly or EE Business, not pay as you go.",
      "Check and write down *#21#, *#61#, *#67# and *#62# plus current voicemail behaviour.",
      "Wait until Telloya confirms the connection test is ready.",
      "On a supported tariff only, replace YOUR TELLOYA NUMBER in **61*YOUR TELLOYA NUMBER# and dial it from that EE line. Treat the destination substitution as confirmation-required.",
      "Check with *#61#. Reverse with ##61# for unanswered only.",
    ],
    restoration: "Cancel unanswered forwarding with ##61#. Do not use ##002# unless you intend to clear every GSM divert, including unrelated business routing. Restoring **61*222*20# only returns unanswered calls to EE voicemail; it does not restore any other recorded settings.",
    unsupportedGuidance:
      "EE pay as you go is not treated as able to forward to Telloya. EE staff said a pay-monthly contract SIM is required. Speak to Telloya rather than forcing a handset setting.",
  },
  {
    slug: "o2",
    name: "O2",
    category: "mobile",
    serviceType: "UK mobile network",
    directoryStatus: "active",
    compatibility: "unverified",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["o2", "telefonica", "tesco host"],
    summary: "O2's current official iPhone guide only publishes GSM codes that send calls to voicemail 901. That is not verified evidence that pay-monthly or PAYG can forward to another number such as Telloya.",
    seoTitle: "O2 call forwarding — confirmation required",
    seoDescription:
      "O2 official device guides show voicemail 901 divert codes only. Forwarding to a Telloya number stays confirmation-required until O2 confirms it for your tariff.",
    intro:
      "O2 is a UK mobile network. The current iPhone 16 help article demonstrates **21*, **61*, **62* and **67* using voicemail 901. That page is a voicemail setup guide, not a tariff table for diverting to another UK number. Community notes about Wi-Fi calling blocking star-hash codes are not treated as official tariff evidence.",
    recommendedForTelloya:
      "Ask O2 whether unanswered forwarding to another UK number is allowed on your pay-monthly or PAYG account. Do not substitute a Telloya number into the 901 voicemail examples until O2 or Telloya confirms that for your tariff.",
    tariffs: [
      { name: "Pay monthly", compatibility: "unverified", notes: "No separate official O2 page was verified that documents forwarding to another number on pay monthly. The iPhone guide only shows 901 voicemail codes." },
      { name: "Pay as you go", compatibility: "unverified", notes: "The same voicemail-only device guide is not evidence that PAYG can divert to Telloya. Confirm with O2." },
    ],
    actions: unpublishedSet(
      "O2's verified public keypad examples send calls to voicemail 901 (for example **61*901*20#). They are not published here as Telloya activation codes. Ask O2 before substituting any other destination.",
    ),
    voicemail:
      "O2 voicemail is 901 on the current iPhone guide. Record *#61# and the other status codes before any experiment. ##61# cancels unanswered forwarding only. Restoring **61*901*20# only returns unanswered calls to voicemail; it does not rebuild other recorded diverts.",
    charges:
      "O2's published voicemail device guide does not list a divert-to-another-number fee. Confirm rating with O2 if they later confirm that destination for your tariff.",
    troubleshooting: [
      { title: "I copied an EE or Vodafone code onto O2", body: "Check *#61# and cancel with ##61# if a divert is set. Do not assume another network's destination rules apply." },
      { title: "Star-hash codes fail", body: "O2 community posts have mentioned turning off Wi-Fi calling. That is community speculation, not a tariff confirmation. Ask O2 if the code is rejected." },
    ],
    support: [
      { label: "O2 iPhone 16 — set up voicemail (GSM divert codes)", href: "https://www.o2.co.uk/help/phones-sims-and-devices/apple/iphone-16-ios-26/basic-settings/set-up-voicemail" },
    ],
    sources: [
      { label: "O2 Help — How to set up voicemail on iPhone 16", url: "https://www.o2.co.uk/help/phones-sims-and-devices/apple/iphone-16-ios-26/basic-settings/set-up-voicemail", publisher: "O2", reviewed, kind: "official-help" },
    ],
    relatedSlugs: ["iphone", "android", "giffgaff", "tesco-mobile", "sky-mobile"],
    lastReviewed: reviewed,
    setupSteps: [
      "Ask O2 whether unanswered forwarding to another UK number is allowed on your tariff.",
      "Do not dial a Telloya destination until O2 or Telloya confirms it.",
      "If you already changed a setting, record *#21#, *#61#, *#67# and *#62# and reverse only that condition.",
    ],
    restoration: "If a divert is active, cancel that condition only (##61#, ##67#, ##62# or ##21#). Do not use ##002# unless you intend to clear every GSM divert. Restoring **61*901*20# only sends unanswered calls to O2 voicemail.",
    unsupportedGuidance: null,
  },
  {
    slug: "vodafone",
    name: "Vodafone",
    category: "mobile",
    serviceType: "UK mobile network",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["vodafone", "vf", "payg divert"],
    summary: "Vodafone publishes GSM divert codes for pay monthly. Pay as you go may only divert to voicemail — not to Telloya.",
    seoTitle: "Vodafone call forwarding and PAYG limits",
    seoDescription:
      "Vodafone official **21*, **61*, **67* and **62* codes with +44, PAYG voicemail-only restriction, cancel codes and Telloya setup cautions.",
    intro:
      "Vodafone's current mobile help page documents diverting incoming calls to another UK number on pay monthly, using +44 instead of a leading 0. The same page states that pay as you go can only divert incoming calls to voicemail.",
    recommendedForTelloya:
      "Pay-monthly customers should use unanswered-call forwarding after Telloya confirms the connection test is ready. Pay-as-you-go customers cannot use Vodafone's published divert-to-another-number instructions. Do not try to bypass that with a handset menu.",
    tariffs: [
      { name: "Pay monthly", compatibility: "supported", notes: "Official help documents divert to another UK landline or mobile, with +44 in the keypad code." },
      { name: "Pay as you go", compatibility: "unsupported", notes: "Vodafone's help page: if you're on Pay as you go, you can only divert incoming calls to voicemail. That is not a Telloya connection." },
      { name: "Pay as you go Big Value Bundle", compatibility: "restricted", notes: "Vodafone mentions Big Value Bundles only for voicemail minute usage, not as permission to divert to another number. Confirm with Vodafone before treating PAYG as supported." },
    ],
    actions: gsmActionSet(
      {
        unanswered: `Vodafone: **61*+44 then the remaining national digits of the allocated number, with no leading 0 and no second +44, then #. ${placeholderNote} Pay as you go must not use this for Telloya.`,
        busy: `Vodafone: **67*+44${VODAFONE_NATIONAL_PLACEHOLDER}# on pay monthly only. Do not type +44 twice.`,
        unreachable: `Vodafone labels this as divert when the phone is switched off: **62*+44${VODAFONE_NATIONAL_PLACEHOLDER}# on pay monthly only.`,
        all: `Vodafone: **21*+44${VODAFONE_NATIONAL_PLACEHOLDER}#. Unconditional. Not Telloya's missed-call setup.`,
      },
      {
        unanswered: { activate: vodafonePlus44Activate("unanswered"), check: "*#61#", cancel: "##61#", appliesTo: "Pay monthly only. Not PAYG." },
        busy: { activate: vodafonePlus44Activate("busy"), check: "*#67#", cancel: "##67#", appliesTo: "Pay monthly only. Not PAYG." },
        unreachable: { activate: vodafonePlus44Activate("unreachable"), check: "*#62#", cancel: "##62#", appliesTo: "Pay monthly only. Not PAYG." },
        all: { activate: vodafonePlus44Activate("all"), check: "*#21#", cancel: "##21#", appliesTo: "Pay monthly only. Not PAYG." },
      },
    ),
    voicemail:
      "Vodafone documents 1212 to divert all calls to voicemail, 1211 to return to standard voicemail, and 1210 to turn voicemail off. Record *#21#, *#61#, *#67# and *#62# first. After a Telloya test, cancel the condition you set (usually ##61#). 1211 only restores standard voicemail behaviour; it does not rebuild other recorded diverts.",
    charges:
      "Vodafone says diverting calls to voicemail on pay monthly or a PAYG Big Value Bundle uses allowance minutes, with standard charges if none remain. Confirm how a divert to your allocated Telloya number is billed on your plan.",
    troubleshooting: [
      { title: "I am on pay as you go", body: "Stop. Vodafone's official page allows PAYG divert to voicemail only. A handset call-forwarding screen is not a workaround. Speak to Telloya about other connection options." },
      { title: "The code is rejected", body: "Use +44 and drop the leading 0, as Vodafone specifies. Check *#61# after a successful tone or pop-up." },
    ],
    support: [{ label: "Vodafone — How do I manage call diverts?", href: "https://www.vodafone.co.uk/help/mobile/how-do-i-manage-call-diverts" }],
    sources: [
      { label: "Vodafone Help — How do I manage call diverts?", url: "https://www.vodafone.co.uk/help/mobile/how-do-i-manage-call-diverts", publisher: "Vodafone", reviewed },
    ],
    relatedSlugs: ["voxi", "talkmobile", "asda-mobile", "lebara", "iphone", "android"],
    lastReviewed: reviewed,
    setupSteps: [
      "Confirm you are on pay monthly, not pay as you go.",
      "Check and write down *#21#, *#61#, *#67# and *#62# plus current voicemail behaviour.",
      "Wait until Telloya confirms the connection test is ready.",
      `Dial **61*+44${VODAFONE_NATIONAL_PLACEHOLDER}# from the Vodafone line. Use the remaining national digits only — no leading 0 and no second +44.`,
      "Check with *#61#. Reverse unanswered forwarding with ##61#.",
    ],
    restoration: `Cancel unanswered forwarding with ##61#. ${CANCEL_ALL_GSM} cancels every GSM divert, including unrelated business routing — use it only as an exceptional last resort. 1211 restores Vodafone's standard voicemail behaviour; it does not restore a previous mix of diverts.`,
    unsupportedGuidance:
      "Pay-as-you-go Vodafone cannot use the published divert-to-another-number codes. Do not use iPhone or Android forwarding menus to bypass that limit. Ask Telloya whether another connection option can be explored for your business.",
  },
  {
    slug: "three",
    name: "Three",
    category: "mobile",
    serviceType: "UK mobile network",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["three", "3uk", "three mobile"],
    summary: "Three bills diverted calls and limits destinations, but does not currently publish keypad codes on an official help page we could verify.",
    seoTitle: "Three call forwarding — confirmation required",
    seoDescription:
      "Three can charge for diverted calls and limits them to UK destinations. Official keypad codes were not verified, so Telloya does not invent them.",
    intro:
      "Three's public price information treats diverted calls as billable and limits them to UK numbers. Telloya could not verify a current official Three help page that lists unanswered, busy, unreachable or all-call keypad codes. This guide therefore leaves those codes empty.",
    recommendedForTelloya:
      "Do not guess GSM codes from another network. Wait for Telloya to confirm both connection-test readiness and the exact Three instruction for your account.",
    tariffs: [
      { name: "Pay monthly", compatibility: "restricted", notes: "Diverted calls can be charged. UK destinations only, according to Three price material. Codes are unpublished here." },
      { name: "Pay as you go", compatibility: "restricted", notes: "PAYG price guides have listed charges for diverted calls. Confirm with Three whether your tariff can divert to a Telloya number at all." },
    ],
    actions: unpublishedSet(
      "Three has not published a current official keypad sequence that Telloya could verify. Do not copy EE, O2 or Vodafone codes onto a Three SIM.",
    ),
    voicemail:
      "Three voicemail behaviour is account-specific. Do not cancel voicemail until you have a verified reverse instruction from Three or from Telloya setup.",
    charges:
      "Three price material has charged diverted calls and restricted them to UK destinations. Confirm the rate for your allocated Telloya number with Three before activating anything.",
    troubleshooting: [
      { title: "A blog listed **61* for Three", body: "Treat unofficial lists as unconfirmed. If Three's own help does not show the code, do not dial it for a live business line." },
      { title: "Handset forwarding is offered", body: "A menu is not proof that Three will deliver the call to Telloya. Confirm with Three and with Telloya first." },
    ],
    support: [{ label: "Three support", href: "https://www.three.co.uk/support" }],
    sources: [
      { label: "Three support", url: "https://www.three.co.uk/support", publisher: "Three", reviewed },
    ],
    relatedSlugs: ["iphone", "android", "id-mobile", "smarty"],
    lastReviewed: reviewed,
    setupSteps: [
      "Do not activate forwarding yet.",
      "Ask Three whether unanswered-call forwarding to a UK 07, 01, 02 or 03 number is allowed on your tariff.",
      "Wait until Telloya confirms the connection test is ready and supplies a verified instruction for your Three account.",
    ],
    restoration: "If you already entered a code from an unofficial list, contact Three support to check and clear diverts. Telloya will not invent a cancel sequence.",
    unsupportedGuidance:
      "Because Three's keypad codes are unverified here, treat this as confirmation-required. If Three cannot forward unanswered calls on your tariff, speak to Telloya rather than forcing a handset setting.",
  },
  {
    slug: "giffgaff",
    name: "giffgaff",
    category: "mobile",
    serviceType: "UK mobile virtual network (O2)",
    directoryStatus: "active",
    compatibility: "supported",
    hostNetwork: "O2",
    successorSlug: null,
    searchTerms: ["giffgaff", "giff gaff", "o2 mvno"],
    summary: "giffgaff's official help covers call forwarding through iPhone and Android menus, and agents, not a published keypad list.",
    seoTitle: "giffgaff call forwarding for Telloya",
    seoDescription:
      "giffgaff officially documents handset call forwarding and agent setup. Keypad codes are not taken from O2 automatically and stay confirmation-required.",
    intro:
      "giffgaff uses the O2 network but does not tell customers to copy O2's 901 codes. Its 9 October 2026 help article walks through iPhone Settings and Android call-forwarding menus, uses 443 for giffgaff voicemail, and says an agent can set all-calls, busy, unanswered or unreachable forwarding if the menus fail.",
    recommendedForTelloya:
      "Use unanswered forwarding to your allocated Telloya number after Telloya confirms the connection test is ready. Prefer giffgaff's published handset or agent path. Do not assume O2 keypad codes will work.",
    tariffs: [
      { name: "giffgaff plans", compatibility: "supported", notes: "Official help documents call forwarding. Charges may come from credit if the destination is not in plan — confirm with giffgaff." },
    ],
    actions: unpublishedSet(
      "giffgaff's current official article does not list GSM keypad codes. Community lists exist; they are not reproduced here. Ask a giffgaff agent or use the published handset steps, then confirm with Telloya.",
    ),
    voicemail:
      "giffgaff voicemail is 443. The official article says to enter 443 if you want calls to go to voicemail. After a Telloya test, switch the unanswered destination back to 443 or disable forwarding in the same menus.",
    charges:
      "giffgaff's forwarding article does not publish a tariff table. Members report that forwarded calls can use credit. Confirm with giffgaff how a call to your allocated Telloya number is billed.",
    troubleshooting: [
      { title: "iPhone only shows always-forward", body: "That iOS screen is unconditional. giffgaff's article still lists busy, unanswered and unreachable on Android and via an agent. Do not turn on always-forward for a missed-call setup." },
      { title: "Menus missing", body: "giffgaff says chat to an agent with the destination number and the option you want. That is their published path, not a Telloya invention." },
    ],
    support: [{ label: "giffgaff — How to manage call forwarding on your phone", href: "https://help.giffgaff.com/en/articles/240687-how-to-manage-call-forwarding-on-your-phone" }],
    sources: [
      { label: "giffgaff Help — How to manage call forwarding on your phone", url: "https://help.giffgaff.com/en/articles/240687-how-to-manage-call-forwarding-on-your-phone", publisher: "giffgaff", reviewed },
    ],
    relatedSlugs: ["o2", "iphone", "android"],
    lastReviewed: reviewed,
    setupSteps: [
      "Wait until Telloya confirms the connection test is ready.",
      "On Android, use Phone → Settings → Calls → Call forwarding → When unanswered, then enter your allocated Telloya number.",
      "On iPhone, the Phone → Call Forwarding toggle is all-calls. If you need unanswered only, use giffgaff's agent path rather than forcing always-forward.",
      "Do not dial O2's 901 codes on a giffgaff SIM unless giffgaff confirms them.",
    ],
    restoration: "Turn the same menu off, or ask a giffgaff agent to remove the divert. Enter 443 only if you want giffgaff voicemail again — that does not restore any other recorded forwarding settings.",
    unsupportedGuidance: null,
  },
  {
    slug: "smarty",
    name: "SMARTY",
    category: "mobile",
    serviceType: "UK mobile virtual network (Three)",
    directoryStatus: "active",
    compatibility: "supported",
    hostNetwork: "Three",
    successorSlug: null,
    searchTerms: ["smarty", "three mvno"],
    summary: "SMARTY publishes its own single-star shortcodes. They are not copied from Three, and they differ from classic GSM double-star codes.",
    seoTitle: "SMARTY call forwarding shortcodes",
    seoDescription:
      "SMARTY official *21*, *61*, *67* and *62* shortcodes, cancel and status checks, plus a caution that Three host-network codes are not assumed.",
    intro:
      "SMARTY's 30 May 2025 help article lists shortcodes for forward all, if busy, if no answer, if unreachable, and all four together. The published activate form uses a single star, for example *21*[dest]#. Do not assume Three's unpublished codes.",
    recommendedForTelloya:
      "Use SMARTY's if-no-answer shortcode after Telloya confirms the connection test is ready. If the published single-star form fails, ask SMARTY rather than switching to another network's double-star code.",
    tariffs: [
      { name: "SMARTY plans", compatibility: "supported", notes: "Official shortcodes are published. Confirm whether forwarded calls are included in your SMARTY plan." },
    ],
    actions: [
      forwardingAction("unanswered", {
        activate: `*61*${TELLOYA_NUMBER_PLACEHOLDER}*20#`,
        check: "*#61#",
        cancel: "##61#",
        appliesTo: "SMARTY SIMs using SMARTY's published shortcodes. Not Three host-network codes.",
        notes: "SMARTY publishes *61*[dest]*[sec]#. The 20 is an example ring delay in seconds. Confirm the delay with SMARTY if the code is rejected.",
      }),
      forwardingAction("busy", {
        activate: `*67*${TELLOYA_NUMBER_PLACEHOLDER}#`,
        check: "*#67#",
        cancel: "##67#",
        appliesTo: "SMARTY SIMs using SMARTY's published shortcodes. Not Three host-network codes.",
        notes: "SMARTY's if-busy activate form is *67*[dest]#.",
      }),
      forwardingAction("unreachable", {
        activate: `*62*${TELLOYA_NUMBER_PLACEHOLDER}#`,
        check: "*#62#",
        cancel: "##62#",
        appliesTo: "SMARTY SIMs using SMARTY's published shortcodes. Not Three host-network codes.",
        notes: "SMARTY's if-unreachable activate form is *62*[dest]#.",
      }),
      forwardingAction("all", {
        activate: `*21*${TELLOYA_NUMBER_PLACEHOLDER}#`,
        check: "*#21#",
        cancel: "##21#",
        appliesTo: "SMARTY SIMs using SMARTY's published shortcodes. Not Three host-network codes.",
        notes: "SMARTY's forward-all form is *21*[dest]#. Unconditional. Not Telloya's missed-call setup. SMARTY also lists *002*[dest]# to set all four conditions at once — do not use that for a standard Telloya connection.",
      }),
    ],
    voicemail:
      "SMARTY's forwarding article does not give a voicemail shortcode. Record *#61# before you change anything. After testing, cancel unanswered forwarding with ##61#. Restoring SMARTY voicemail from SMARTY help does not rebuild other recorded diverts.",
    charges:
      "SMARTY's forwarding article does not state a divert charge. Confirm with SMARTY whether calls to your allocated Telloya number come out of plan minutes.",
    troubleshooting: [
      { title: "Single-star code fails", body: "Stay on SMARTY's published form first. Community reports of a missing extra star are not official. Ask SMARTY before trying another pattern." },
      { title: "I copied a Three code", body: "Revert using SMARTY's cancel shortcodes and confirm status with *#61#." },
    ],
    support: [{ label: "SMARTY — Setting up Call Forwarding", href: "https://help.smarty.co.uk/en/articles/1463317-setting-up-call-forwarding" }],
    sources: [
      { label: "SMARTY Help — Setting up Call Forwarding", url: "https://help.smarty.co.uk/en/articles/1463317-setting-up-call-forwarding", publisher: "SMARTY", reviewed },
    ],
    relatedSlugs: ["three", "iphone", "android"],
    lastReviewed: reviewed,
    setupSteps: [
      "Check and write down *#21#, *#61#, *#67# and *#62# plus current voicemail behaviour.",
      "Wait until Telloya confirms the connection test is ready.",
      "Dial *61*YOUR TELLOYA NUMBER*20# from the SMARTY line, using SMARTY's published single-star form.",
      "Check with *#61#.",
      "Cancel unanswered forwarding with ##61#.",
    ],
    restoration: "SMARTY publishes ##61# to cancel unanswered forwarding. #002# / ##21# are broader clears — treat them as exceptional last resorts because they can remove every divert, not only the Telloya test. Restoring voicemail from SMARTY help does not rebuild other recorded settings.",
    unsupportedGuidance: null,
  },
  {
    slug: "tesco-mobile",
    name: "Tesco Mobile",
    category: "mobile",
    serviceType: "UK mobile virtual network (O2)",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: "O2",
    successorSlug: null,
    searchTerms: ["tesco", "tesco mobile"],
    summary: "Tesco Mobile pay-monthly terms say call forwarding is not available. Pay as you go is unconfirmed. Handset menus are not a workaround.",
    seoTitle: "Tesco Mobile call forwarding limits",
    seoDescription:
      "Tesco Mobile pay monthly does not include call forwarding. PAYG is unverified. Do not copy O2 codes or use a handset setting to bypass the restriction.",
    intro:
      "Tesco Mobile uses the O2 network, but it does not inherit O2's divert feature set. Tesco Mobile's pay-monthly service terms (customers who joined or upgraded on or after December 2024, January 2026 document) state that visual voicemail, conference calling and call forwarding are not available on the network.",
    recommendedForTelloya:
      "Do not activate forwarding on Tesco Mobile pay monthly. Do not copy O2's 901 codes. If you are on pay as you go, ask Tesco Mobile first — their PAYG terms do not confirm the feature.",
    tariffs: [
      { name: "Pay monthly", compatibility: "unsupported", notes: "Official pay-monthly terms: call forwarding is not available on the network." },
      { name: "Pay as you go", compatibility: "unverified", notes: "PAYG help documents **61*905*11*[seconds]# only to change ring time before Tesco voicemail 905. That is not forwarding to Telloya." },
    ],
    actions: unpublishedSet(
      "Tesco Mobile does not publish a divert-to-another-number code. Pay monthly terms exclude call forwarding. The PAYG **61*905 ring-time code is voicemail-only.",
    ),
    voicemail:
      "Tesco voicemail is 905. Pay monthly rings for 30 seconds before voicemail. PAYG customers can change that delay with **61*905*11*10#, 20 or 30. None of those steps send the call to Telloya.",
    charges:
      "Not applicable for pay-monthly forwarding, which Tesco says is unavailable. Do not incur exploratory charges by dialling O2 codes on a Tesco SIM.",
    troubleshooting: [
      { title: "iPhone Call Forwarding is on", body: "A handset toggle cannot guarantee delivery if Tesco's network has disabled forwarding. Turn it off and speak to Telloya." },
      { title: "I am on pay as you go", body: "Ask Tesco Mobile whether divert to another number is allowed. Until they confirm, treat it as unverified." },
    ],
    support: [
      { label: "Tesco Mobile — Using voicemail", href: "https://www.tescomobile.com/help/device-help/using-voicemail" },
      { label: "Tesco Mobile pay-monthly terms (January 2026)", href: "https://www.tescomobile.com/content/dam/tesco-mobile/terms-and-conditions/pay-monthly/Tesco-Mobile-Pay-Monthly-Service-redline-Terms-and-Conditions-January-2026.pdf" },
    ],
    sources: [
      { label: "Tesco Mobile pay-monthly service terms (January 2026)", url: "https://www.tescomobile.com/content/dam/tesco-mobile/terms-and-conditions/pay-monthly/Tesco-Mobile-Pay-Monthly-Service-redline-Terms-and-Conditions-January-2026.pdf", publisher: "Tesco Mobile", reviewed },
      { label: "Tesco Mobile — Using voicemail", url: "https://www.tescomobile.com/help/device-help/using-voicemail", publisher: "Tesco Mobile", reviewed },
    ],
    relatedSlugs: ["o2", "iphone", "android"],
    lastReviewed: reviewed,
    setupSteps: [
      "Do not dial a divert-to-Telloya code on Tesco Mobile pay monthly.",
      "If you are on PAYG, ask Tesco Mobile whether unanswered forwarding to another UK number is allowed.",
      "Speak to Telloya about alternative connection options if Tesco cannot forward the line.",
    ],
    restoration: "If you enabled an iPhone or Android always-forward experiment, turn that menu off. Tesco voicemail remains 905.",
    unsupportedGuidance:
      "Pay-monthly Tesco Mobile cannot use call forwarding according to Tesco's own terms. Handset settings are not a workaround. Speak to Telloya if you need another way to connect the business line.",
  },
  {
    slug: "sky-mobile",
    name: "Sky Mobile",
    category: "mobile",
    serviceType: "UK mobile virtual network (O2)",
    directoryStatus: "active",
    compatibility: "supported",
    hostNetwork: "O2",
    successorSlug: null,
    searchTerms: ["sky", "sky mobile"],
    summary: "Sky documents call divert on its talk-features help and allows forwarding to UK 01, 02, 03 and 07 numbers on typical tariffs.",
    seoTitle: "Sky Mobile call forwarding for Telloya",
    seoDescription:
      "Sky Mobile can forward to UK landlines and mobiles. Keypad codes follow Sky's making-a-call article; confirm the tones on your handset before live use.",
    intro:
      "Sky Mobile runs on O2 but publishes its own talk-features help, including a section on diverting calls. Sky has told customers that forwarded calls to a UK 07 mobile or 01, 02 or 03 landline are charged as if you made that call, and may be inclusive on unlimited call plans.",
    recommendedForTelloya:
      "Use unanswered-call forwarding after Telloya confirms the connection test is ready. Sky's public article is JavaScript-rendered, so keypad codes stay confirmation-required until you see Sky's on-page tones.",
    tariffs: [
      { name: "Sky Mobile plans", compatibility: "supported", notes: "Sky documents forwarding to UK 07, 01, 02 and 03 numbers. Inclusive treatment depends on your calls-and-texts allowance." },
    ],
    actions: unpublishedSet(
      "Sky's official talk-features article includes diverting calls, but the live page did not expose keypad text to our 12 December 2026 review. Use the Sky article on your device, or ask Sky, rather than copying O2's 901 codes.",
    ),
    voicemail:
      "Restore Sky voicemail from Sky's own voicemail help after you cancel a Telloya divert. Do not assume O2's 901 number applies to Sky Mobile.",
    charges:
      "Sky has stated that a forwarded call is charged as a call from Sky Mobile to the destination. Unlimited calls-and-texts plans typically include UK 07, 01, 02 and 03 destinations. Confirm rating for your allocated Telloya number.",
    troubleshooting: [
      { title: "O2 codes on a Sky SIM", body: "Sky is not O2 retail. Follow sky.com/help/articles/making-a-call or Sky support." },
      { title: "Always-forward turned on", body: "That hides ordinary rings. Cancel it before using unanswered forwarding for Telloya." },
    ],
    support: [{ label: "Sky Help — Talk features when making or receiving a call", href: "https://www.sky.com/help/articles/making-a-call" }],
    sources: [
      { label: "Sky Help — Talk features when making or receiving a call", url: "https://www.sky.com/help/articles/making-a-call", publisher: "Sky", reviewed },
    ],
    relatedSlugs: ["o2", "iphone", "android"],
    lastReviewed: reviewed,
    setupSteps: [
      "Open Sky's making-a-call article on the Sky Mobile handset.",
      "Wait until Telloya confirms the connection test is ready.",
      "Set unanswered divert to your allocated Telloya number using the instruction Sky shows you.",
      "If Sky's page does not load the codes, ask Sky rather than inventing them.",
    ],
    restoration: "Use the cancel instruction on Sky's talk-features article, then confirm the divert is off. Restore Sky voicemail from Sky help if needed.",
    unsupportedGuidance: null,
  },
  mvnoUnverified({
    slug: "id-mobile",
    name: "iD Mobile",
    category: "mobile",
    serviceType: "UK mobile virtual network (Three)",
    hostNetwork: "Three",
    hostSlug: "three",
    searchTerms: ["id mobile", "idmobile", "three mvno"],
    summary: "iD Mobile has not published keypad divert codes that Telloya could verify. Staff community replies point at handset settings, which are not a guaranteed network feature.",
    seoTitle: "iD Mobile call forwarding — confirmation required",
    seoDescription:
      "iD Mobile forwarding is unconfirmed. Do not copy Three codes. Wait for iD Mobile or Telloya to verify unanswered-call forwarding on your tariff.",
    intro:
      "iD Mobile uses Three. Community replies from iD staff have told customers to look in handset settings rather than an account page. That is not the same as a verified public code list, and a menu cannot override a network that blocks forwarding.",
    recommendedForTelloya:
      "Ask iD Mobile whether unanswered forwarding to a UK number is allowed on your plan. Wait for Telloya's connection-test confirmation before changing anything.",
    tariffs: [
      { name: "iD Mobile plans", compatibility: "unverified", notes: "No official public keypad list was verified on 12 December 2026." },
    ],
    voicemail: "Restore iD Mobile voicemail from iD help after any test. Do not assume Three voicemail numbers.",
    charges: "Unverified. Ask iD Mobile how a forwarded call to your allocated Telloya number would be billed.",
    troubleshooting: [
      { title: "Android shows call forwarding", body: "A menu is not confirmation that iD Mobile will complete the divert. Ask iD Mobile before relying on it." },
    ],
    support: [{ label: "iD Mobile help", href: "https://www.idmobile.co.uk/support" }],
    sources: [{ label: "iD Mobile support", url: "https://www.idmobile.co.uk/support", publisher: "iD Mobile", reviewed }],
    relatedSlugs: ["three"],
    setupSteps: [
      "Contact iD Mobile and ask whether unanswered-call forwarding to another UK number is supported on your tariff.",
      "Do not copy Three keypad codes unless iD Mobile confirms them.",
      "Wait for Telloya to confirm connection-test readiness.",
    ],
    restoration: "If you enabled a handset divert experimentally, turn that menu off and confirm with iD Mobile that no network divert remains.",
  }),
  mvnoUnverified({
    slug: "voxi",
    name: "VOXI",
    category: "mobile",
    serviceType: "UK mobile virtual network (Vodafone)",
    hostNetwork: "Vodafone",
    hostSlug: "vodafone",
    searchTerms: ["voxi", "vodafone mvno"],
    summary: "VOXI is a Vodafone brand. Telloya does not assume Vodafone's **21* pay-monthly codes or PAYG voicemail-only rule apply until VOXI says so.",
    seoTitle: "VOXI call forwarding — confirmation required",
    seoDescription:
      "VOXI has no verified public divert-to-Telloya codes here. Do not copy Vodafone pay-monthly instructions onto a VOXI SIM without VOXI confirmation.",
    intro:
      "VOXI uses Vodafone's network. Vodafone retail pay-as-you-go can only divert to voicemail, and pay monthly uses +44 GSM codes. VOXI is a different product. Until VOXI publishes or confirms the same rules, both the codes and the PAYG restriction stay unverified for VOXI.",
    recommendedForTelloya: "Ask VOXI whether unanswered forwarding to another UK number is allowed, then wait for Telloya's connection-test confirmation.",
    tariffs: [{ name: "VOXI plans", compatibility: "unverified", notes: "Do not inherit Vodafone PAYM or PAYG rules automatically." }],
    voicemail: "Use VOXI's own voicemail help. Do not assume Vodafone 1212 applies.",
    charges: "Unverified. Ask VOXI how forwarded calls are billed.",
    troubleshooting: [{ title: "I used a Vodafone **61*+44 code", body: "Check with VOXI whether that divert exists, then clear it if it was not authorised for your brand." }],
    support: [{ label: "VOXI help", href: "https://www.voxi.co.uk/help" }],
    sources: [{ label: "VOXI help", url: "https://www.voxi.co.uk/help", publisher: "VOXI", reviewed }],
    relatedSlugs: ["vodafone"],
    setupSteps: ["Ask VOXI to confirm unanswered forwarding.", "Wait for Telloya connection-test readiness.", "Do not activate a guessed code."],
    restoration: "If a guessed Vodafone code was dialled, ask VOXI to confirm and cancel any divert.",
  }),
  mvnoUnverified({
    slug: "talkmobile",
    name: "Talkmobile",
    category: "mobile",
    serviceType: "UK mobile virtual network (Vodafone)",
    hostNetwork: "Vodafone",
    hostSlug: "vodafone",
    searchTerms: ["talkmobile", "talk mobile"],
    summary: "Talkmobile has no verified official divert-to-another-number codes in this review. Vodafone retail instructions are not copied across.",
    seoTitle: "Talkmobile call forwarding — confirmation required",
    seoDescription:
      "Talkmobile forwarding is unconfirmed. Do not use Vodafone keypad codes until Talkmobile or Telloya verifies them for your SIM.",
    intro: "Talkmobile is a Vodafone-based brand. Official Talkmobile keypad divert instructions were not verified on 12 December 2026.",
    recommendedForTelloya: "Confirm with Talkmobile, then wait for Telloya before changing live routing.",
    tariffs: [{ name: "Talkmobile plans", compatibility: "unverified", notes: "No official public code list verified." }],
    voicemail: "Follow Talkmobile voicemail help, not Vodafone 121x codes, unless Talkmobile says they apply.",
    charges: "Unverified. Ask Talkmobile before diverting.",
    troubleshooting: [{ title: "No code on the Talkmobile site", body: "Leave the fields empty. Ask Talkmobile rather than importing Vodafone's page." }],
    support: [{ label: "Talkmobile help", href: "https://www.talkmobile.co.uk/help" }],
    sources: [{ label: "Talkmobile help", url: "https://www.talkmobile.co.uk/help", publisher: "Talkmobile", reviewed }],
    relatedSlugs: ["vodafone"],
    setupSteps: ["Ask Talkmobile whether unanswered forwarding is supported.", "Wait for Telloya.", "Do not invent codes."],
    restoration: "Ask Talkmobile to clear any unexpected divert.",
  }),
  mvnoUnverified({
    slug: "asda-mobile",
    name: "Asda Mobile",
    category: "mobile",
    serviceType: "UK mobile virtual network (Vodafone)",
    hostNetwork: "Vodafone",
    hostSlug: "vodafone",
    searchTerms: ["asda", "asda mobile"],
    summary: "Asda Mobile forwarding codes were not verified against a current official help page. Vodafone codes are not assumed.",
    seoTitle: "Asda Mobile call forwarding — confirmation required",
    seoDescription:
      "Asda Mobile has no verified divert codes here. Confirm with Asda Mobile before forwarding unanswered calls to Telloya.",
    intro: "Asda Mobile uses Vodafone. A current official Asda Mobile keypad list for divert-to-another-number was not verified on 12 December 2026.",
    recommendedForTelloya: "Ask Asda Mobile, then wait for Telloya's connection-test confirmation.",
    tariffs: [{ name: "Asda Mobile plans", compatibility: "unverified", notes: "Do not inherit Vodafone PAYG voicemail-only or PAYM +44 codes automatically." }],
    voicemail: "Use Asda Mobile voicemail help to restore messages after any test.",
    charges: "Unverified. Ask Asda Mobile about forwarded-call charges.",
    troubleshooting: [{ title: "Copied a Vodafone code", body: "Ask Asda Mobile whether a divert is set, then cancel it through their support if needed." }],
    support: [{ label: "Asda Mobile help", href: "https://www.asdamobile.com/help" }],
    sources: [{ label: "Asda Mobile help", url: "https://www.asdamobile.com/help", publisher: "Asda Mobile", reviewed }],
    relatedSlugs: ["vodafone"],
    setupSteps: ["Confirm with Asda Mobile.", "Wait for Telloya.", "Do not activate an unverified code."],
    restoration: "Ask Asda Mobile to check and clear diverts.",
  }),
  mvnoUnverified({
    slug: "lebara",
    name: "Lebara",
    category: "mobile",
    serviceType: "UK mobile virtual network (Vodafone)",
    hostNetwork: "Vodafone",
    hostSlug: "vodafone",
    searchTerms: ["lebara"],
    summary: "Lebara UK forwarding codes were not verified from official documentation. Do not copy Vodafone retail codes.",
    seoTitle: "Lebara UK call forwarding — confirmation required",
    seoDescription:
      "Lebara UK has no verified public divert codes in this help centre. Confirm with Lebara before sending unanswered calls to Telloya.",
    intro: "Lebara UK uses Vodafone's network. Official Lebara UK keypad divert instructions were not verified on 12 December 2026.",
    recommendedForTelloya: "Ask Lebara whether unanswered forwarding to a UK number is allowed on your plan, then wait for Telloya.",
    tariffs: [{ name: "Lebara UK plans", compatibility: "unverified", notes: "International Lebara sites are not a source for UK keypad codes." }],
    voicemail: "Use Lebara UK voicemail help to restore messages.",
    charges: "Unverified. Ask Lebara UK about forwarded-call charges.",
    troubleshooting: [{ title: "International Lebara codes", body: "Ignore other-country pages. Ask Lebara UK." }],
    support: [{ label: "Lebara UK help", href: "https://www.lebara.co.uk/en/help.html" }],
    sources: [{ label: "Lebara UK help", url: "https://www.lebara.co.uk/en/help.html", publisher: "Lebara", reviewed }],
    relatedSlugs: ["vodafone"],
    setupSteps: ["Confirm with Lebara UK.", "Wait for Telloya.", "Do not invent codes."],
    restoration: "Ask Lebara UK to clear any divert.",
  }),
  mvnoUnverified({
    slug: "lyca-mobile",
    name: "Lyca Mobile",
    category: "mobile",
    serviceType: "UK mobile virtual network (EE)",
    hostNetwork: "EE",
    hostSlug: "ee",
    searchTerms: ["lyca", "lycamobile", "lyca mobile"],
    summary: "Lyca Mobile UK forwarding codes were not verified from official documentation. EE 222 codes are not assumed.",
    seoTitle: "Lyca Mobile call forwarding — confirmation required",
    seoDescription:
      "Lyca Mobile UK has no verified divert-to-Telloya codes here. Confirm with Lyca before using unanswered-call forwarding.",
    intro: "Lyca Mobile UK uses EE. Official Lyca keypad divert-to-another-number instructions were not verified on 12 December 2026.",
    recommendedForTelloya: "Ask Lyca Mobile UK, then wait for Telloya before changing live calls.",
    tariffs: [{ name: "Lyca Mobile UK", compatibility: "unverified", notes: "Do not copy EE **61*222 codes onto a Lyca SIM without Lyca confirmation." }],
    voicemail: "Use Lyca Mobile UK voicemail help, not EE 222, unless Lyca says 222 applies.",
    charges: "Unverified. Ask Lyca Mobile UK about forwarded-call charges.",
    troubleshooting: [{ title: "EE device-guide codes", body: "Those pages are for EE SIMs. Ask Lyca before dialling them." }],
    support: [{ label: "Lyca Mobile UK help", href: "https://www.lycamobile.co.uk/en/help/" }],
    sources: [{ label: "Lyca Mobile UK help", url: "https://www.lycamobile.co.uk/en/help/", publisher: "Lyca Mobile", reviewed }],
    relatedSlugs: ["ee"],
    setupSteps: ["Confirm with Lyca Mobile UK.", "Wait for Telloya.", "Do not copy EE codes automatically."],
    restoration: "Ask Lyca Mobile UK to clear any divert.",
  }),
  mvnoUnverified({
    slug: "utility-warehouse",
    name: "Utility Warehouse",
    category: "mobile",
    serviceType: "UK mobile virtual network (EE)",
    hostNetwork: "EE",
    hostSlug: "ee",
    searchTerms: ["utility warehouse", "uw mobile", "utilitywarehouse"],
    summary: "Utility Warehouse mobile forwarding codes were not verified from official help. EE codes are not copied across.",
    seoTitle: "Utility Warehouse mobile forwarding — confirmation required",
    seoDescription:
      "Utility Warehouse mobile has no verified public divert codes here. Confirm with UW before forwarding unanswered calls to Telloya.",
    intro: "Utility Warehouse mobile uses EE. A current official UW keypad list for divert-to-another-number was not verified on 12 December 2026.",
    recommendedForTelloya: "Ask Utility Warehouse whether unanswered forwarding is included, then wait for Telloya.",
    tariffs: [{ name: "UW mobile", compatibility: "unverified", notes: "Do not assume EE Business or EE consumer codes." }],
    voicemail: "Use Utility Warehouse voicemail help to restore messages.",
    charges: "Unverified. Ask Utility Warehouse about forwarded-call charges.",
    troubleshooting: [{ title: "EE 222 on a UW SIM", body: "Ask UW whether that divert is valid. Do not leave an unverified code active." }],
    support: [{ label: "Utility Warehouse help", href: "https://uw.co.uk/help" }],
    sources: [{ label: "Utility Warehouse help", url: "https://uw.co.uk/help", publisher: "Utility Warehouse", reviewed }],
    relatedSlugs: ["ee"],
    setupSteps: ["Confirm with Utility Warehouse.", "Wait for Telloya.", "Do not activate EE codes automatically."],
    restoration: "Ask Utility Warehouse to check and clear diverts.",
  }),
  {
    slug: "bt-digital-voice",
    name: "BT Digital Voice",
    category: "landline",
    serviceType: "BT home Digital Voice",
    directoryStatus: "active",
    compatibility: "supported",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["bt", "digital voice", "bt home phone", "call minder"],
    summary: "BT Digital Voice includes call diversion. Official codes are single-star *21*, *61* and *67*. Call Minder sits behind an active diversion.",
    seoTitle: "BT Digital Voice call diversion for Telloya",
    seoDescription:
      "BT Digital Voice *21*, *61* and *67* diversion codes, status checks, Call Minder notes and the unanswered-call method Telloya uses.",
    intro:
      "BT's Digital Voice help documents call diversion from a handset plugged into the hub, and from Digital Voice handsets. Diversion is included. Calls diverted to non-BT destinations are charged at the standard rate for that destination and may use an inclusive call package.",
    recommendedForTelloya:
      "Use *61* unanswered diversion to your allocated Telloya number after Telloya confirms the connection test is ready. Leave *21* all-call diversion off unless Telloya has asked for it.",
    tariffs: [
      { name: "BT Digital Voice home", compatibility: "supported", notes: "Call diversion is included. Charged as a call to the diverted-to number when that number is not a BT mobile, BT home phone or BT Digital Voice service." },
    ],
    actions: landlineSet({
      unanswered: `${placeholderNote} BT: *61* number # diverts calls you do not answer within 15 seconds. Check with *#61#.`,
      busy: `${placeholderNote} BT: *67* number # when the phone is engaged. Check with *#67#.`,
      all: "BT: *21* number # diverts every call. Unconditional. Not Telloya's missed-call setup. Check with *#21#.",
    }),
    voicemail:
      "BT Call Minder takes lower priority than an active diversion. After you cancel a Telloya divert, confirm Call Minder is still the fallback you want. BT's check codes are *#21#, *#61# and *#67#.",
    charges:
      "BT: diversion is free to set. Diverted calls to BT mobile, BT home phones or BT Digital Voice are free. Other destinations use the standard call rate and may come from an inclusive package. Confirm rating for your allocated Telloya number.",
    troubleshooting: [
      { title: "No announcement after *61*", body: "Use a tone-dialling handset on the Digital Voice line, not a mobile. BT also offers a Calling Features menu on HD Digital Voice handsets." },
      { title: "Call Minder still answers", body: "Check *#61# to see which number is set. An old BT voicemail divert may still be stored." },
    ],
    support: [{ label: "BT — All about Call Diversion for Digital Voice", href: "https://www.bt.com/help/home-phone/digital-voice-calling-features-/call-diversion-for-digital-voice" }],
    sources: [
      { label: "BT Help — Call Diversion for Digital Voice", url: "https://www.bt.com/help/home-phone/digital-voice-calling-features-/call-diversion-for-digital-voice", publisher: "BT", reviewed },
    ],
    relatedSlugs: ["bt-business", "virgin-media", "iphone"],
    lastReviewed: reviewed,
    setupSteps: [
      "Wait until Telloya confirms the connection test is ready.",
      "From the Digital Voice line, dial *61*YOUR TELLOYA NUMBER#.",
      "Listen for BT's success announcement and check with *#61#.",
      "Cancel with #61# if you need to reverse the change.",
    ],
    restoration: "Dial #61# to cancel unanswered diversion, #67# for busy, #21# for all calls. Then check *#61# and restore Call Minder if you still want BT voicemail.",
    unsupportedGuidance: null,
  },
  {
    slug: "bt-business",
    name: "BT Business",
    category: "business",
    serviceType: "BT Business landline and Digital Voice for Business",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["bt business", "digital voice for business", "call director", "cloud voice"],
    summary: "BT Business call diversion is a paid landline feature with *21*, *61* and *67*. Digital Voice for Business is configured in the portal, not with those codes.",
    seoTitle: "BT Business call diversion for Telloya",
    seoDescription:
      "BT Business landline diversion codes, the paid-feature warning, and Digital Voice for Business portal forwarding — including Call Forwarding Always versus no-answer.",
    intro:
      "BT Business publishes two different products. Classic phone-line call diversion is an added paid feature with single-star codes 21, 61 and 67. Digital Voice for Business uses the portal: Call Forwarding Always, Busy, No Answer, Not Reachable and Selective. Always overrides the conditional options.",
    recommendedForTelloya:
      "Prefer Call Forwarding No Answer (or landline *61*) after Telloya confirms the connection test is ready. Do not enable Call Forwarding Always unless Telloya has asked for unconditional routing.",
    tariffs: [
      { name: "BT Business phone line (call diversion add-on)", compatibility: "restricted", notes: "BT says call diversion is an added feature you need to have set up. Without it, the codes will not work." },
      { name: "Digital Voice for Business", compatibility: "supported", notes: "Portal features include No Answer, Busy, Not Reachable and Always. Always overrides the others." },
    ],
    actions: [
      forwardingAction("unanswered", {
        activate: landlineActivate("unanswered"),
        check: landlineCheck("unanswered"),
        cancel: landlineCancel("unanswered"),
        appliesTo: "BT Business landline with the paid call-diversion add-on. Not Digital Voice for Business portal users.",
        notes: "Landline product only, and only if call diversion is on the account. Digital Voice for Business: use Call Forwarding No Answer in the portal instead of this code.",
      }),
      forwardingAction("busy", {
        activate: landlineActivate("busy"),
        check: landlineCheck("busy"),
        cancel: landlineCancel("busy"),
        appliesTo: "BT Business landline with the paid call-diversion add-on. Not Digital Voice for Business portal users.",
        notes: "Landline *67*. Portal users should set Call Forwarding Busy in Digital Voice for Business.",
      }),
      unpublishedAction("unreachable", "Classic BT Business landline help lists 21, 61 and 67 only. Not Reachable exists on Digital Voice for Business in the portal, not as a published landline star code."),
      forwardingAction("all", {
        activate: landlineActivate("all"),
        check: landlineCheck("all"),
        cancel: landlineCancel("all"),
        appliesTo: "BT Business landline with the paid call-diversion add-on, or portal Call Forwarding Always on Digital Voice for Business. Unconditional.",
        notes: "Landline *21* or portal Call Forwarding Always. Unconditional. Overrides other Digital Voice for Business forwarding. Not Telloya's missed-call setup.",
      }),
    ],
    voicemail:
      "BT warns that an intermittent dial tone on Call Minder means a new message, not that a divert is set. After testing, cancel *61* / portal No Answer and confirm voicemail or Call Minder is the fallback you want.",
    charges:
      "Landline call diversion is a paid add-on. Diverted calls are billed as calls to the destination. Digital Voice for Business charging depends on the business agreement — confirm with BT before activating.",
    troubleshooting: [
      { title: "Codes do nothing", body: "The landline add-on may be missing. BT also says outgoing call barring (*#34#) blocks diversion. Digital Voice for Business users should ignore landline codes and use the portal." },
      { title: "Always is on", body: "Call Forwarding Always overrides Busy, No Answer and Not Reachable. Turn Always off before setting No Answer for Telloya." },
    ],
    support: [
      { label: "BT Business — Using Call diversion to forward calls", href: "https://business.bt.com/help/article/phone-line-and-services/call-diversion/using-call-diversion-to-forward-calls/" },
      { label: "Digital Voice for Business — call forwarding", href: "https://business.bt.com/help/guides/guide-to-digital-voice-for-business/i-need-help-with/call-forwarding-on-digital-voice-for-business/" },
    ],
    sources: [
      { label: "BT Business — Using Call diversion to forward calls", url: "https://business.bt.com/help/article/phone-line-and-services/call-diversion/using-call-diversion-to-forward-calls/", publisher: "BT Business", reviewed },
      { label: "BT Business — Call forwarding on Digital Voice for Business", url: "https://business.bt.com/help/guides/guide-to-digital-voice-for-business/i-need-help-with/call-forwarding-on-digital-voice-for-business/", publisher: "BT Business", reviewed },
      { label: "BT Business — Call Diversion problem solving", url: "https://business.bt.com/help/article/phone-line-and-services/call-diversion/call-diversion-problem-solving/", publisher: "BT Business", reviewed },
    ],
    relatedSlugs: ["bt-digital-voice", "eight-x-eight", "gamma"],
    lastReviewed: reviewed,
    setupSteps: [
      "Identify whether the line is a classic BT Business phone line or Digital Voice for Business.",
      "Wait until Telloya confirms the connection test is ready.",
      "Phone line: confirm the paid diversion feature is on, then dial *61*YOUR TELLOYA NUMBER#.",
      "Digital Voice for Business: set Call Forwarding No Answer in the portal. Leave Call Forwarding Always off.",
    ],
    restoration: "Phone line: #61#, #67# or #21#. Digital Voice for Business: disable the portal feature and restore the previous hunt-group or voicemail destination you noted down.",
    unsupportedGuidance:
      "If the landline add-on is not present and the site is not on Digital Voice for Business, BT diversion will not be available. Speak to Telloya about other connection options rather than forcing a handset setting.",
  },
  {
    slug: "virgin-media",
    name: "Virgin Media",
    category: "landline",
    serviceType: "Virgin Media home landline",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["virgin", "virgin media", "cable landline"],
    summary: "Virgin Media documents all-call diversion as a paid extra. Conditional unanswered codes are not in the official landline article.",
    seoTitle: "Virgin Media landline call diversion",
    seoDescription:
      "Virgin Media official *21* all-call diversion, Red area *70, monthly extra charge, voicemail conflict, and why unanswered forwarding is unconfirmed.",
    intro:
      "Virgin Media's landline help documents call diversion with *21* (or *70 in the Red service area), cancelled with #21# (or #70). The feature is a paid extra, listed at £2.25 a month on the current help page, and the article describes diverting calls — not a separate unanswered or busy code.",
    recommendedForTelloya:
      "Telloya's standard setup is unanswered-call forwarding. Virgin Media's official landline article only documents all-call diversion. Do not invent *61* for Virgin Media. Speak to Virgin Media and Telloya before using unconditional *21* on a live business line.",
    tariffs: [
      { name: "Virgin Media landline", compatibility: "restricted", notes: "Diversion is a paid extra. Official help documents all-call *21* / Red-area *70. Conditional codes are unpublished." },
    ],
    actions: [
      unpublishedAction("unanswered", "Virgin Media's official set-up-call-diversion article does not publish an unanswered *61* code. Do not copy BT's *61* onto a Virgin landline."),
      unpublishedAction("busy", "Busy-call diversion is not in Virgin Media's official landline diversion article."),
      unpublishedAction("unreachable", "Unreachable-call diversion is not in Virgin Media's official landline diversion article."),
      forwardingAction("all", {
        activate: `*21*${TELLOYA_NUMBER_PLACEHOLDER}#`,
        check: null,
        cancel: "#21#",
        confirmationRequired: true,
        appliesTo: "Virgin Media landline with the paid diversion extra. All-call only. Not unanswered forwarding.",
        notes: "Virgin Media documents *21*number# (Red area *70number#). This is all-call diversion. Your phone will not ring. Confirmation is required with Telloya before using it as a business connection. Red-area cancel is #70#.",
      }),
    ],
    voicemail:
      "Virgin Media warns that voicemail and diversion can conflict. Turn voicemail off if diversion will not set, and restore voicemail after you cancel #21# or #70#.",
    charges:
      "Virgin Media's help page lists call diversion as £2.25 a month extra at last review. Diverted calls are also calls to the destination. Confirm both the extra and the destination rate before activating.",
    troubleshooting: [
      { title: "I need missed calls only", body: "Virgin Media has not published a conditional code here. Do not guess. Ask Virgin Media and Telloya." },
      { title: "*21* is rejected", body: "The paid extra may be missing, voicemail may be blocking it, or the line may be in the Red area that uses *70." },
    ],
    support: [{ label: "Virgin Media — Set up call diversion", href: "https://www.virginmedia.com/help/landline/set-up-call-diversion" }],
    sources: [
      { label: "Virgin Media — Set up call diversion", url: "https://www.virginmedia.com/help/landline/set-up-call-diversion", publisher: "Virgin Media", reviewed },
    ],
    relatedSlugs: ["bt-digital-voice", "virgin-mobile", "iphone"],
    lastReviewed: reviewed,
    setupSteps: [
      "Do not turn on *21* until Telloya has confirmed that all-call diversion is acceptable for your connection test.",
      "Confirm the paid diversion extra is on the Virgin Media account.",
      "If Telloya has agreed all-call diversion, dial *21*YOUR TELLOYA NUMBER# (or *70 in the Red area).",
      "Cancel with #21# or #70# after the test unless Telloya has asked you to leave it on.",
    ],
    restoration: "Dial #21# (Red area #70#). Restore Virgin Media voicemail from their voicemail help if you turned it off to set the divert.",
    unsupportedGuidance:
      "If you need unanswered-only forwarding and Virgin Media cannot provide it, do not use *21* as a silent substitute. Speak to Telloya about other connection options.",
  },
  {
    slug: "eight-x-eight",
    name: "8x8",
    category: "business",
    serviceType: "Business hosted voice",
    directoryStatus: "active",
    compatibility: "unverified",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["8x8", "eight by eight", "hosted voice"],
    summary: "8x8 call forwarding is configured in the 8x8 admin portal. Telloya does not publish guessed star codes for hosted voice.",
    seoTitle: "8x8 call forwarding for Telloya",
    seoDescription:
      "8x8 forwarding is set in the business portal. Confirm unanswered or no-answer routing with 8x8 and wait for Telloya before changing a live number.",
    intro:
      "8x8 is a business voice platform. Forwarding, sequential ring and no-answer rules live in the administrator portal and can differ between 8x8 Work, X Series and call-queue licences. There is no single public UK keypad list that Telloya can verify for every 8x8 customer.",
    recommendedForTelloya:
      "Ask the 8x8 administrator to add no-answer forwarding to your allocated Telloya number after Telloya confirms the connection test is ready. Do not enable always-forward unless Telloya has asked for it.",
    tariffs: [{ name: "8x8 business voice", compatibility: "unverified", notes: "Feature names and licences vary. Confirm no-answer forwarding with 8x8, not from a mobile GSM table." }],
    actions: unpublishedSet("8x8 does not have a verified public UK keypad sequence in this help centre. Use the 8x8 admin portal and 8x8 support."),
    voicemail: "Note the existing 8x8 voicemail or call-queue destination before changing no-answer routing, so it can be restored after a test.",
    charges: "8x8 outbound or forwarded-call charges depend on the business contract. Confirm with 8x8.",
    troubleshooting: [{ title: "Always-forward is enabled", body: "That is unconditional. Turn it off and use no-answer or sequential ring if 8x8 offers those on your licence." }],
    support: [{ label: "8x8 support", href: "https://support.8x8.com/" }],
    sources: [{ label: "8x8 support", url: "https://support.8x8.com/", publisher: "8x8", reviewed }],
    relatedSlugs: ["gamma", "3cx", "bt-business"],
    lastReviewed: reviewed,
    setupSteps: [
      "Ask the 8x8 administrator which no-answer feature exists on your licence.",
      "Wait until Telloya confirms the connection test is ready.",
      "Point no-answer routing at your allocated Telloya number. Leave always-forward off.",
    ],
    restoration: "Restore the previous 8x8 voicemail, queue or user destination you recorded before the test.",
    unsupportedGuidance: null,
  },
  {
    slug: "gamma",
    name: "Gamma",
    category: "business",
    serviceType: "Business hosted voice",
    directoryStatus: "active",
    compatibility: "unverified",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["gamma", "horizon", "horizon voice"],
    summary: "Gamma Horizon and related business voice products use an admin portal. Official keypad codes are not published here.",
    seoTitle: "Gamma hosted voice forwarding for Telloya",
    seoDescription:
      "Gamma business voice forwarding is configured with your reseller or Horizon portal. Confirm no-answer routing before sending callers to Telloya.",
    intro:
      "Gamma supplies hosted voice through partners. Horizon users typically change call forwarding, sequential ring and voicemail in the Horizon portal. Telloya has not verified a single public keypad table that applies to every Gamma reseller.",
    recommendedForTelloya:
      "Ask the Gamma partner to set no-answer forwarding to your allocated Telloya number after Telloya confirms the connection test is ready.",
    tariffs: [{ name: "Gamma Horizon / hosted voice", compatibility: "unverified", notes: "Portal labels differ between resellers. Confirm the no-answer feature with the partner." }],
    actions: unpublishedSet("Gamma forwarding is portal-based. This help centre does not invent Horizon star codes."),
    voicemail: "Record the current Horizon voicemail or group destination before changing no-answer routing.",
    charges: "Confirm forwarded-call charges with the Gamma partner.",
    troubleshooting: [{ title: "Reseller and Gamma disagree", body: "Follow the partner who bills the seats. Do not mix BT landline *61* into a Horizon user." }],
    support: [{ label: "Gamma support", href: "https://www.gamma.co.uk/support/" }],
    sources: [{ label: "Gamma support", url: "https://www.gamma.co.uk/support/", publisher: "Gamma", reviewed }],
    relatedSlugs: ["eight-x-eight", "3cx", "bt-business"],
    lastReviewed: reviewed,
    setupSteps: [
      "Ask the Gamma partner for the no-answer forwarding control on your seats.",
      "Wait for Telloya's connection-test confirmation.",
      "Point no-answer routing at your allocated Telloya number.",
    ],
    restoration: "Restore the previous Horizon destination recorded before the test.",
    unsupportedGuidance: null,
  },
  {
    slug: "3cx",
    name: "3CX",
    category: "business",
    serviceType: "Business telephone system",
    directoryStatus: "active",
    compatibility: "unverified",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["3cx", "pbx"],
    summary: "3CX forwarding is configured per extension and status. There is no UK carrier keypad list to publish.",
    seoTitle: "3CX call forwarding for Telloya",
    seoDescription:
      "3CX no-answer forwarding is set on the extension. Confirm the status profile with your installer and wait for Telloya before pointing it at a Telloya number.",
    intro:
      "3CX systems send unanswered calls according to each extension's status (available, away, do not disturb) and exceptions. Installers differ. Telloya does not publish a generic star code for 3CX.",
    recommendedForTelloya:
      "Ask the 3CX administrator to add a no-answer forward to your allocated Telloya number on the status you use when you cannot pick up, after Telloya confirms the connection test is ready.",
    tariffs: [{ name: "3CX hosted or on-site", compatibility: "unverified", notes: "Licences and trunk rules vary. Confirm with the installer that external forwarding is allowed." }],
    actions: unpublishedSet("3CX has no verified public UK keypad sequence in this help centre. Use the 3CX management console."),
    voicemail: "Note the current 3CX voicemail or ring-group destination before changing the no-answer exception.",
    charges: "Outbound forwarding uses the 3CX trunk tariff. Confirm with the installer.",
    troubleshooting: [{ title: "Only internal forwards work", body: "The trunk or licence may block external destinations. That is a 3CX or carrier restriction, not something an iPhone menu can fix." }],
    support: [{ label: "3CX documentation", href: "https://www.3cx.com/docs/" }],
    sources: [{ label: "3CX documentation", url: "https://www.3cx.com/docs/", publisher: "3CX", reviewed }],
    relatedSlugs: ["eight-x-eight", "gamma", "bt-business"],
    lastReviewed: reviewed,
    setupSteps: [
      "Ask the 3CX administrator which status should forward unanswered calls.",
      "Wait for Telloya's connection-test confirmation.",
      "Set an external no-answer destination to your allocated Telloya number on that status only.",
    ],
    restoration: "Remove the external exception and restore the previous 3CX voicemail or group.",
    unsupportedGuidance: null,
  },
  {
    slug: "iphone",
    name: "iPhone",
    category: "device",
    serviceType: "Apple iOS handset settings",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["iphone", "ios", "apple", "call forwarding settings"],
    summary: "iPhone Settings → Phone → Call Forwarding is all-call forwarding. It is not a substitute for carrier unanswered-call codes, and it cannot override a blocked network.",
    seoTitle: "iPhone call forwarding and Telloya",
    seoDescription:
      "iPhone Call Forwarding is unconditional. Use your provider's unanswered-call method for Telloya, and never treat the iOS toggle as a workaround for a blocked carrier.",
    intro:
      "Apple's Call Forwarding screen under Settings → Phone forwards every call while it is on. It does not offer busy, unanswered or unreachable options. Carrier GSM or landline codes, where the provider publishes them, remain the way to set conditional missed-call forwarding.",
    recommendedForTelloya:
      "Do not use iPhone Call Forwarding for a standard Telloya missed-call setup. Follow the provider guide for unanswered-call forwarding instead. If the carrier blocks forwarding, the iPhone toggle cannot guarantee delivery.",
    tariffs: [
      { name: "Any UK SIM in an iPhone", compatibility: "restricted", notes: "The menu is all-calls only. Conditional forwarding still depends on the telephone provider." },
    ],
    actions: [
      unpublishedAction("unanswered", "iOS does not expose unanswered-call forwarding in Settings → Phone → Call Forwarding. Use the provider's published code or portal."),
      unpublishedAction("busy", "iOS does not expose busy-call forwarding in that screen. Use the provider guide."),
      unpublishedAction("unreachable", "iOS does not expose unreachable-call forwarding in that screen. Use the provider guide."),
      forwardingAction("all", {
        activate: null,
        check: null,
        cancel: null,
        confirmationRequired: true,
        notes: "Settings → Phone → Call Forwarding → enable, then enter YOUR TELLOYA NUMBER. This is unconditional. Your iPhone will not ring. Do not use it as a missed-call setup, and do not use it to bypass a carrier that has disabled forwarding.",
      }),
    ],
    voicemail:
      "Turning iPhone Call Forwarding on usually stops the carrier voicemail for as long as the toggle stays on. Switch it off to restore the previous carrier behaviour, then use the provider's voicemail codes if needed.",
    charges: "The iPhone does not set the price. The telephone provider charges the forwarded leg according to its tariff.",
    troubleshooting: [
      { title: "Call Forwarding is greyed out", body: "The carrier or account may not allow it. That is a provider restriction. Do not treat a greyed-out toggle as a Telloya fault." },
      { title: "I need unanswered only", body: "Leave the iOS toggle off. Open the guide for EE, O2, Vodafone, BT Digital Voice or your MVNO instead." },
    ],
    support: [{ label: "Apple — Forward calls on iPhone", href: "https://support.apple.com/en-gb/guide/iphone/iph3d27193c/ios" }],
    sources: [
      { label: "Apple Support — Forward calls that you can’t answer on iPhone", url: "https://support.apple.com/en-gb/guide/iphone/iph3d27193c/ios", publisher: "Apple", reviewed },
    ],
    relatedSlugs: ["android", "ee", "o2", "vodafone", "giffgaff"],
    lastReviewed: reviewed,
    setupSteps: [
      "Identify the telephone provider, not only the handset.",
      "Open that provider's Telloya guide for unanswered-call forwarding.",
      "Leave Settings → Phone → Call Forwarding off unless Telloya has explicitly agreed all-call forwarding.",
    ],
    restoration: "Settings → Phone → Call Forwarding → turn off. Then restore carrier voicemail from the provider guide.",
    unsupportedGuidance:
      "If Call Forwarding is unavailable or the carrier blocks it, the iPhone cannot work around that restriction. Speak to Telloya about other connection options.",
  },
  {
    slug: "android",
    name: "Android",
    category: "device",
    serviceType: "Android handset settings",
    directoryStatus: "active",
    compatibility: "restricted",
    hostNetwork: null,
    successorSlug: null,
    searchTerms: ["android", "samsung", "pixel", "call forwarding settings"],
    summary: "Many Android phones show always, busy, unanswered and unreachable forwarding. Those menus still depend on the SIM, and they cannot override a carrier block.",
    seoTitle: "Android call forwarding and Telloya",
    seoDescription:
      "Android call-forwarding menus can show unanswered forwarding, but they are not a workaround if the UK provider has disabled the feature.",
    intro:
      "Google Pixel, Samsung and other Android phones often expose four forwarding types in the Phone app: always, when busy, when unanswered and when unreachable. Menu names vary. The network still has to honour the request. A visible toggle is not proof that Tesco Mobile pay monthly, Vodafone PAYG or another restricted tariff will deliver the call to Telloya.",
    recommendedForTelloya:
      "If your provider's guide publishes a keypad code, prefer that code. If the provider's official path is the Android menu, use When unanswered after Telloya confirms the connection test is ready. Never use Always forward for a missed-call setup.",
    tariffs: [
      { name: "Any UK SIM in an Android phone", compatibility: "restricted", notes: "Menus differ by manufacturer. Delivery depends on the telephone provider, not the skin." },
    ],
    actions: [
      forwardingAction("unanswered", {
        activate: null,
        check: null,
        cancel: null,
        confirmationRequired: true,
        notes: "Phone app → three-dot menu → Settings → Calls → Call forwarding → When unanswered → YOUR TELLOYA NUMBER. Samsung may nest this under Supplementary services. Confirmation is still required with the provider.",
      }),
      forwardingAction("busy", {
        activate: null,
        check: null,
        cancel: null,
        confirmationRequired: true,
        notes: "Use When busy only if Telloya has asked for that extra condition.",
      }),
      forwardingAction("unreachable", {
        activate: null,
        check: null,
        cancel: null,
        confirmationRequired: true,
        notes: "Use When unreachable only if Telloya has asked for that extra condition.",
      }),
      forwardingAction("all", {
        activate: null,
        check: null,
        cancel: null,
        confirmationRequired: true,
        notes: "Always forward is unconditional. Do not use it for Telloya's missed-call setup, and do not use it to bypass a carrier restriction.",
      }),
    ],
    voicemail:
      "Disabling the Android unanswered rule usually returns calls to carrier voicemail. If it does not, use the provider's voicemail restoration codes.",
    charges: "Android does not set the price. The telephone provider charges the forwarded leg.",
    troubleshooting: [
      { title: "Option missing or errors when saving", body: "The SIM may not allow that divert. Follow the provider guide. Do not keep retrying as a workaround." },
      { title: "Always forward was on", body: "Turn it off, then set When unanswered only if the provider allows it." },
    ],
    support: [{ label: "Google — Manage call forwarding (example Pixel help)", href: "https://support.google.com/phoneapp/answer/2811844" }],
    sources: [
      { label: "Google Phone app help — Call forwarding", url: "https://support.google.com/phoneapp/answer/2811844", publisher: "Google", reviewed },
    ],
    relatedSlugs: ["iphone", "giffgaff", "ee", "o2", "vodafone"],
    lastReviewed: reviewed,
    setupSteps: [
      "Open the Telloya guide for the SIM brand first.",
      "If that guide says to use Android menus, wait for Telloya's connection-test confirmation.",
      "Set When unanswered to YOUR TELLOYA NUMBER. Leave Always forward off.",
    ],
    restoration: "Turn each Android forwarding rule off, then restore carrier voicemail from the provider guide.",
    unsupportedGuidance:
      "If Android reports that forwarding is unavailable, the provider has restricted it. Speak to Telloya rather than installing a third-party dialler to force the feature.",
  },
  {
    slug: "orange",
    name: "Orange UK",
    category: "mobile",
    serviceType: "Legacy UK mobile brand",
    directoryStatus: "legacy",
    compatibility: "unsupported",
    hostNetwork: "EE",
    successorSlug: "ee",
    searchTerms: ["orange", "orange uk", "ee legacy"],
    summary: "Orange UK is a discontinued consumer brand. Remaining services are on EE. Use the EE guide, not historic Orange leaflets.",
    seoTitle: "Orange UK call forwarding — use EE",
    seoDescription:
      "Orange UK is a legacy brand. Call forwarding for remaining customers follows current EE instructions, not old Orange divert leaflets.",
    intro:
      "Orange UK consumer mobile was combined into EE. Historic Orange divert leaflets are not a current official source. If the SIM still works, treat it as EE and follow the current EE guide after Telloya confirms the connection test is ready.",
    recommendedForTelloya: "Open the EE guide. Discard any Orange-branded code list you still have on paper.",
    tariffs: [{ name: "Legacy Orange UK SIMs", compatibility: "unsupported", notes: "The Orange brand is discontinued. Remaining service is EE's responsibility." }],
    actions: unpublishedSet("Do not use historic Orange codes. Follow the current EE guide if the service still works."),
    voicemail: "EE voicemail is 222 for current EE device guides. Do not keep an old Orange voicemail number without checking with EE.",
    charges: "See the EE guide.",
    troubleshooting: [{ title: "Old Orange *21* card", body: "Ignore it. Use EE's current device-guide pattern or ask EE." }],
    support: [{ label: "EE Business — manage call diverts", href: "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/" }],
    sources: [
      { label: "EE Business — How do I set up and manage call diverts?", url: "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/", publisher: "EE", reviewed },
    ],
    relatedSlugs: ["ee", "t-mobile"],
    lastReviewed: reviewed,
    setupSteps: ["Use the EE call forwarding guide.", "Do not dial codes from old Orange paperwork."],
    restoration: "Follow EE restoration on the EE guide.",
    unsupportedGuidance: "Orange UK is not an active consumer brand. If the number has already moved, follow EE or the operator that now bills the SIM.",
  },
  {
    slug: "t-mobile",
    name: "T-Mobile UK",
    category: "mobile",
    serviceType: "Legacy UK mobile brand",
    directoryStatus: "legacy",
    compatibility: "unsupported",
    hostNetwork: "EE",
    successorSlug: "ee",
    searchTerms: ["t-mobile", "tmobile", "ee legacy"],
    summary: "T-Mobile UK is a discontinued consumer brand. Remaining services are on EE. Use the EE guide.",
    seoTitle: "T-Mobile UK call forwarding — use EE",
    seoDescription:
      "T-Mobile UK is a legacy brand. Remaining customers should follow current EE call-forwarding instructions, not historic T-Mobile codes.",
    intro:
      "T-Mobile UK consumer mobile was combined into EE. Historic T-Mobile divert codes are not a current official source. If the SIM still works, follow EE.",
    recommendedForTelloya: "Open the EE guide. Do not keep using T-Mobile branded instructions.",
    tariffs: [{ name: "Legacy T-Mobile UK SIMs", compatibility: "unsupported", notes: "The T-Mobile UK consumer brand is discontinued." }],
    actions: unpublishedSet("Do not use historic T-Mobile UK codes. Follow the current EE guide if the service still works."),
    voicemail: "See the EE guide (voicemail 222 on current EE device guides).",
    charges: "See the EE guide.",
    troubleshooting: [{ title: "Old T-Mobile leaflet", body: "Ignore it. Use EE's current help." }],
    support: [{ label: "EE Business — manage call diverts", href: "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/" }],
    sources: [
      { label: "EE Business — How do I set up and manage call diverts?", url: "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/", publisher: "EE", reviewed },
    ],
    relatedSlugs: ["ee", "orange"],
    lastReviewed: reviewed,
    setupSteps: ["Use the EE call forwarding guide."],
    restoration: "Follow EE restoration on the EE guide.",
    unsupportedGuidance: "T-Mobile UK is not an active consumer brand. Follow EE or the operator that now bills the SIM.",
  },
  {
    slug: "virgin-mobile",
    name: "Virgin Mobile",
    category: "mobile",
    serviceType: "Legacy UK consumer mobile brand",
    directoryStatus: "legacy",
    compatibility: "unsupported",
    hostNetwork: null,
    successorSlug: "virgin-media",
    searchTerms: ["virgin mobile", "virgin consumer mobile"],
    summary: "Virgin Mobile consumer SIMs were discontinued. This page is not Virgin Media landline. Do not use old Virgin Mobile divert cards.",
    seoTitle: "Virgin Mobile (legacy) call forwarding",
    seoDescription:
      "Virgin Mobile consumer service is discontinued. For a Virgin Media home phone, use the Virgin Media landline guide instead.",
    intro:
      "Virgin Mobile as a consumer mobile brand was wound down. Remaining customers were moved. Historic Virgin Mobile divert codes are not a current official source. Virgin Media landline is a different, active product.",
    recommendedForTelloya:
      "If you have a Virgin Media home phone, use the Virgin Media landline guide. If you now have another mobile network, open that network's guide instead.",
    tariffs: [{ name: "Legacy Virgin Mobile SIMs", compatibility: "unsupported", notes: "The consumer mobile brand is discontinued." }],
    actions: unpublishedSet("Virgin Mobile consumer service is discontinued. Do not dial historic Virgin Mobile codes. Use the operator that now bills the number."),
    voicemail: "Follow the current operator's voicemail help.",
    charges: "Not applicable to a discontinued consumer brand.",
    troubleshooting: [{ title: "I have a Virgin landline", body: "That is Virgin Media, not Virgin Mobile. Open the Virgin Media landline guide." }],
    support: [{ label: "Virgin Media landline — set up call diversion", href: "https://www.virginmedia.com/help/landline/set-up-call-diversion" }],
    sources: [
      { label: "Virgin Media — Set up call diversion", url: "https://www.virginmedia.com/help/landline/set-up-call-diversion", publisher: "Virgin Media", reviewed },
    ],
    relatedSlugs: ["virgin-media", "ee", "o2", "vodafone"],
    lastReviewed: reviewed,
    setupSteps: ["Identify who now bills the number.", "Open that operator's Telloya guide.", "Do not use old Virgin Mobile paperwork."],
    restoration: "Follow the current operator's cancel instructions.",
    unsupportedGuidance: "Virgin Mobile consumer service is not an active product. Speak to Telloya if you are unsure which network now holds the number.",
  },
]
