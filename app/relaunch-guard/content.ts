import { guardOffer, guardPrice } from "@/lib/guard-offer"

export const guardSeo = {
  titlePage: "Google Business Profile Monitoring | Relaunch Guard",
  description:
    "Relaunch Guard is twice-daily Google Business Profile monitoring. New online setup is not currently available. Existing subscriptions continue under their terms.",
  canonical: "/relaunch-guard",
} as const

export const guardHero = {
  eyebrow: "Relaunch Guard",
  title: "Google Business Profile monitoring is not currently available",
  lead: "Relaunch Guard is a twice-daily manual monitoring service. It is currently unavailable for new customers. Existing subscriptions and any separately agreed monitoring period continue under their existing terms.",
  price: `${guardPrice} per month, per location`,
  priceLabel: "Listed price when monitoring is active",
  supporting: "New online purchases, setup, included 30-day periods and member discounts are not offered to new customers while the service is unavailable. If you already have a profile or review problem, start an assessment instead.",
  secondaryCta: "How monitoring works when it is active",
  secondaryHref: "#how-monitoring-works",
} as const

export const guardCoverage = {
  title: "What we check",
  cards: [
    {
      title: "Your profile",
      text: "We check whether your profile is available and review the status information we can access.",
    },
    {
      title: "Your business details",
      text: "We look for changes to key details, including your business name, address or service area, opening hours and contact information.",
    },
    {
      title: "Your reviews",
      text: "We check for new or changed reviews and look more closely at anything that may need your attention.",
    },
  ],
  note: "We compare what we can see with the starting details agreed during setup. We may not see every change, and a missing listing does not automatically mean Google has suspended it.",
} as const

export const guardSchedule = {
  title: "Morning and evening. Every day.",
  body: "When monitoring is active, our team checks your profile and reviews each morning and evening, UK time, including weekends and bank holidays. These checks are carried out manually.",
  followUp: "If we find something concerning, we review it and email you with the details and our recommended next step.",
  supporting: "Checks are scheduled, not continuous. Changes can happen between checks.",
} as const

export const guardSetup = {
  id: "how-monitoring-works",
  title: "How monitoring starts when it is offered",
  steps: [
    {
      title: "Tell us about your business",
      text: "Send your profile link and tell us how many locations you’d like monitored.",
    },
    {
      title: "Give us permission",
      text: "We explain the monitoring scope and ask you to add us as a Manager of the relevant Business Profile. You keep ownership.",
    },
    {
      title: "We check access",
      text: "We confirm access and complete an initial check. For multiple locations, we confirm each profile and the total monthly price.",
    },
    {
      title: "Confirm payment and start",
      text: "Once setup is ready, you complete payment. We then confirm when your monitoring starts.",
    },
  ],
  security:
    "You never need to share your Google password or verification codes. Manager access allows changes, but Guard checks and alerts by default. Changes to your profile require separate approval.",
} as const

export const guardIntervention = {
  title: "If something needs more work",
  body: "Guard includes an explanation of what we found and what we recommend next. Recovery work and review challenges are separate services. We’ll explain the work and the fee before you decide.",
  links: [
    { label: "Profile Recovery", href: "/business-profile-recovery" },
    { label: "Review Protection", href: "/review-protection" },
  ],
  benefitTitle: "Existing paid-member terms",
  benefitBody: `New customers cannot claim a monitoring discount while Guard is unavailable. If paid Guard monitoring is already active for a location, you receive ${guardOffer.managedDiscountPercent}% off our standard Managed Profile Recovery and Managed Review Protection fees for an eligible new issue at that location under those existing terms.`,
  disclosureSummary: "Which issues qualify?",
  disclosure: [
    "The issue must arise while paid Guard monitoring is active for the affected location. Problems that already existed when monitoring started are excluded.",
    "The discount does not apply to Guided support, Guard subscription fees or custom and bulk quotations. It cannot be combined with another offer.",
    "Once we agree a discounted fee for a case, cancelling Guard does not remove that discount. Managed fees still depend on the successful outcome agreed for that case.",
  ],
} as const

export const guardIncluded = {
  title: "Existing included monitoring periods",
  body: `New customers cannot start a complimentary ${guardOffer.includedRecoveryDays}-day monitoring period while Guard is unavailable. If you already have a separately agreed included period after Managed Profile Recovery, that arrangement continues under its existing terms.`,
  followUp: `Where an existing included period is already active, it started at activation. Continuing at ${guardPrice} per month remains a later choice and is not started automatically.`,
  supporting: "This is not an offer to new customers while monitoring is unavailable.",
} as const

export const guardFaqTitle = "If you already have Guard"

export const guardFaqs = [
  {
    q: "Can I subscribe if nothing is wrong?",
    a: ["Guard is designed as a standalone monitoring service. It is currently unavailable for new customers. Existing subscriptions continue under their terms."],
  },
  {
    q: "Is monitoring automated?",
    a: [
      "No. When monitoring is active, our team carries out the checks manually. We plan to add supported Google integrations after approval and testing, but there is no confirmed date for that change.",
    ],
  },
  {
    q: "Can Guard prevent a suspension or remove a review?",
    a: [
      "No. Guard helps you notice and understand changes. It cannot prevent Google from suspending a profile or guarantee that a review will be removed.",
    ],
  },
  {
    q: "What access do you need?",
    a: [
      "We ask you to add us as a Manager of the Business Profile you want monitored. You remain the owner. We do not need access to your Gmail or your Google password.",
    ],
  },
  {
    q: "Can you monitor several locations?",
    a: [
      "Yes. The price is per Business Profile/location. Tell us how many you need during setup, and we’ll confirm the profiles and total monthly cost before payment.",
    ],
  },
  {
    q: "When do I pay?",
    a: [
      "If setup is offered, payment is arranged after we confirm access and complete the initial check. Sending an enquiry or a setup form does not take payment or activate monitoring. New online setup is not currently available.",
    ],
  },
  {
    q: "What happens if you can’t complete a check?",
    a: [
      "We retry and record the interruption. If a scheduled check remains incomplete, we let you know. If access is lost, we ask you to restore it and pause billing for unavailable coverage.",
    ],
  },
  {
    q: "What if an email cannot reach me?",
    a: [
      "If you provided a phone number, we can try calling you to resolve the contact problem. We verify any replacement email address before updating it. If no working alert channel remains, we pause the service and billing.",
    ],
  },
  {
    q: "How do I cancel?",
    a: [
      "Contact us to cancel. There is no cancellation fee. Normally, monitoring continues until the end of your paid month and does not renew. If you ask us to stop immediately, we return the unused portion of that month.",
      "A separately agreed recovery or review case continues under its own terms.",
    ],
    contactLink: true,
  },
  {
    q: "Can my monthly price change?",
    a: [
      "Yes. We give you at least 30 days’ notice of the new price and the renewal date it would apply from. We ask you to accept the change before charging the higher price. If you don’t accept, your subscription ends before that renewal.",
    ],
  },
] as const

export const guardClose = {
  title: "Guard is not currently available for new customers",
  body: "Online setup, new purchases and new-customer monitoring offers are closed. Contact us only if you already have a monitoring arrangement, or start an assessment if you have a profile or review problem.",
  supporting: "Already dealing with a profile or review problem?",
  assessmentLabel: "Start an assessment",
  assessmentHref: "/get-help",
} as const
