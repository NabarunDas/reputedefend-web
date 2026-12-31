import {
  managedBusinessNumberAddon,
  managedBusinessNumberAdvertiseCopy,
  managedBusinessNumberExhaustionCopy,
  managedBusinessNumberFreephoneCopy,
} from "./managed-business-number"
import { formatGbpPrice } from "./pricing"

const price = formatGbpPrice(managedBusinessNumberAddon.monthlyPriceGbp)

export const businessNumberOverview = {
  seo: {
    title: "Managed Business Number – Dedicated UK Number for Telloya",
    description:
      "Get a dedicated UK business number from Telloya. Calls ring your existing mobile first. Telloya answers when the call is not accepted. No call forwarding configuration required.",
  },
  hero: {
    eyebrow: "Optional add-on",
    title: managedBusinessNumberAddon.name,
    lead:
      "No call forwarding? No problem. Keep your existing number where supported conditional forwarding is available, or use a dedicated UK business number that rings your existing mobile first while routing minutes remain, then Telloya can answer if the call is not accepted.",
    price: `${price} / month additional`,
    cta: "Ask about a business number",
    href: managedBusinessNumberAddon.enquireHref,
    note: "This is an optional add-on to Basic, Growth or Pro. Custom is quoted separately. An enquiry does not create a charge or a subscription.",
  },
  cases: {
    title: "When a managed number helps",
    items: [
      {
        title: "Forwarding is not available",
        text: "Some telephone providers and plans do not support missed-call forwarding. Telloya can still provide a dedicated business number that rings your existing mobile.",
      },
      {
        title: "Forwarding has been difficult to configure",
        text: "If setup with your current provider has been unsuccessful, a managed number avoids provider forwarding codes. Callers use the new business number instead.",
      },
      {
        title: "You want a professional UK business number",
        text: "Use a dedicated business number without buying another handset. Calls still ring the mobile you already use.",
      },
    ],
  },
  flow: {
    title: "How a managed business call is handled",
    steps: [
      {
        title: "Caller dials your managed business number",
        text: "The dedicated number is the number you advertise. Direct calls to your original mobile are not intercepted.",
      },
      {
        title: "Your existing mobile rings first",
        text: "While routing minutes remain available, you can press 1 to accept the call. You do not configure call forwarding on the mobile.",
      },
      {
        title: "Telloya answers if the call is not accepted",
        text: "Unanswered, declined or unaccepted calls are handled by the AI receptionist, subject to its allowance.",
      },
    ],
    note: managedBusinessNumberAdvertiseCopy,
  },
  inclusions: {
    title: "What is included",
    price,
    items: [
      "One dedicated UK business number, replacing the standard included receptionist number",
      `${managedBusinessNumberAddon.routingMinutesPerPeriod.toLocaleString("en-GB")} eligible UK mobile routing minutes each monthly billing period`,
      "Calls ring your existing mobile first, while routing minutes remain available",
      "Telloya answers when the call is not accepted",
      "No call forwarding configuration required",
      "AI receptionist minutes remain separate and unchanged",
    ],
    unused: "Routing minutes remaining at the end of a billing period expire.",
    exhaustion: managedBusinessNumberExhaustionCopy,
    overage: "There are no additional mobile routing overage charges. Exhausted routing minutes do not create a routing overage bill.",
  },
  minutes: {
    title: "Routing minutes and AI minutes are different",
    routing:
      "Mobile routing minutes count carrier-billable time while a caller is connected through to your mobile. They reset on your subscription billing date.",
    ai: "AI receptionist minutes count time Telloya spends handling the call. They follow your plan allowance and the existing authorised overage policy.",
    boundary:
      "Mobile routing minutes and AI receptionist minutes are counted separately. Once all included mobile routing minutes are exhausted, later calls in that period go directly to the AI receptionist, subject to your remaining AI receptionist allowance.",
  },
  advertising: {
    title: "Advertise the new number",
    body: managedBusinessNumberAdvertiseCopy,
    points: [
      "Update your website, Google Business Profile, invoices and vehicles when the number is assigned.",
      "Keep your original mobile for personal calls if you wish. Telloya does not answer those calls automatically.",
      "Provisioning is arranged by Telloya. Numbers are not issued from this website.",
    ],
  },
  faq: [
    {
      q: "Does this replace my current mobile number?",
      a: "No. Your existing mobile stays yours. Callers use the new managed business number for Telloya routing.",
    },
    {
      q: "Do I need to set up call forwarding?",
      a: "No. Customers using a managed number do not configure call forwarding on their mobile.",
    },
    {
      q: "Will Telloya answer calls to my original mobile?",
      a: "No. The managed number does not intercept calls dialled directly to your original mobile.",
    },
    {
      q: "What happens when routing minutes run out?",
      a: managedBusinessNumberExhaustionCopy,
    },
    {
      q: "Do leftover routing minutes move to the next month?",
      a: "No. Routing minutes remaining at period end expire.",
    },
    {
      q: "Does this change my AI receptionist minutes?",
      a: "No. Your plan's AI receptionist allowance stays the same. AI overage, where authorised, stays at the published rate.",
    },
    {
      q: "Can I add this myself after I subscribe?",
      a: "No. Managed Business Number is agreed through the existing commercial offer process. Customers cannot enable a paid add-on independently.",
    },
    {
      q: "Is this available on Custom plans?",
      a: "Custom is quoted separately. Basic, Growth and Pro can include the add-on at the published monthly price.",
    },
    {
      q: managedBusinessNumberFreephoneCopy.question,
      a: `${managedBusinessNumberFreephoneCopy.invitation} ${managedBusinessNumberFreephoneCopy.boundary}`,
    },
  ],
  cta: {
    title: "Ask us about a dedicated business number",
    body: "Tell us how you would like to connect Telloya. We will help you choose between keeping your existing number and a managed business number.",
    button: "Ask about a business number",
    href: managedBusinessNumberAddon.enquireHref,
  },
  freephone: managedBusinessNumberFreephoneCopy,
} as const
