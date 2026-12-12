export const callForwardingLanding = {
  seo: {
    title: "UK Call Forwarding Help Centre",
    description:
      "Check whether a UK mobile, landline or business telephone provider can forward unanswered calls to Telloya, how to set it up, how to check it and how to reverse it.",
  },
  hero: {
    eyebrow: "UK Call Forwarding Help Centre",
    title: "Know whether your line can send missed calls to Telloya.",
    lead:
      "Use this guide before you change any telephone settings. Wait until Telloya confirms a connection test is ready. Then set unanswered-call forwarding to your allocated Telloya number — never an internal demonstration number.",
  },
  safety: {
    title: "Before you change anything",
    points: [
      "Wait until Telloya confirms your connection test is ready. Activating forwarding earlier can send live callers to a number that is not yet answering.",
      "Before you change anything, check and write down the current divert status (*#21#, *#61#, *#67#, *#62# where the provider publishes them) and how voicemail currently behaves. That record is what you restore later.",
      "Use the labelled placeholder YOUR TELLOYA NUMBER until Telloya has allocated your number. Do not publish or dial an internal demonstration number.",
      "Copy a code, replace the placeholder, then dial it yourself from the line you want to divert. This website never executes a dial code.",
      "Unanswered-call forwarding is conditional: your phone rings first. All-call forwarding is unconditional: every call leaves immediately. They are not interchangeable.",
      "Reverse only the condition you set, for example ##61# for unanswered forwarding. ##002# cancels every GSM divert and can remove unrelated business routing. Use that blanket reset only as an exceptional last resort.",
      "Putting voicemail back with a single code does not restore a previous mix of diverts. Re-apply the settings you recorded.",
      "Handset menus are not a guaranteed workaround if your provider blocks forwarding. Do not assume an MVNO uses the same codes as its host network.",
    ],
  },
  categories: [
    {
      id: "mobile",
      title: "Mobile",
      lead: "UK consumer and MVNO SIMs. Compatibility and codes vary even when two brands share a host network.",
    },
    {
      id: "landline",
      title: "Home landline",
      lead: "Digital Voice and cable home phones often use a single-star landline code, not the mobile GSM form.",
    },
    {
      id: "business",
      title: "Business telephone",
      lead: "Hosted voice and business landlines are usually configured in an admin portal. Confirm with the provider before changing a live hunt group.",
    },
    {
      id: "device",
      title: "Handset guides",
      lead: "iPhone and Android menus can display forwarding controls. They do not override a carrier that has blocked the feature.",
    },
  ],
  methods: {
    title: "Conditional and unconditional forwarding",
    lead: "Telloya is built around missed calls, not a permanent divert of every inbound ring.",
    items: [
      {
        title: "Unanswered, busy and unreachable",
        kind: "Conditional",
        body: "The call tries your line first. It moves only if you do not answer, the line is busy, or the handset cannot be reached. Unanswered forwarding is the Telloya default when a provider supports it.",
      },
      {
        title: "All-call forwarding",
        kind: "Unconditional",
        body: "Every inbound call is sent on at once. Your phone does not ring. Use this only if Telloya and your provider have agreed it. Turning it on by mistake will hide ordinary calls from you.",
      },
    ],
  },
  unsupported: {
    title: "If your provider cannot forward calls",
    lead: "A blocked or unavailable divert does not mean Telloya can be forced through a handset setting.",
    points: [
      "Do not treat iPhone or Android call-forwarding screens as a way around a carrier restriction. If the network refuses the feature, the handset cannot guarantee delivery to Telloya.",
      "Ask whether a different tariff, a business voice product, or a second number can forward unanswered calls. Compatibility is confirmed before a Telloya service starts.",
      "If forwarding cannot be arranged, Telloya may not be suitable for that line. Enquire and we will say so clearly rather than ask you to experiment with live callers.",
    ],
  },
  faq: [
    {
      q: "Should I turn forwarding on as soon as I enquire?",
      a: "No. Wait until Telloya confirms that a connection test is ready. An enquiry, a demonstration or a queued test notice is not permission to divert live calls.",
    },
    {
      q: "Which forwarding type should I use?",
      a: "Use unanswered-call forwarding when your provider supports it, so your phone still rings. All-call forwarding sends every call away immediately and is not the standard Telloya setup.",
    },
    {
      q: "Can I use the same codes as my host network?",
      a: "Not automatically. An MVNO can restrict or hide forwarding even when it rides on EE, O2, Vodafone or Three. Follow that brand's own help, or treat the codes as confirmation-required.",
    },
    {
      q: "What if the official page does not list a code?",
      a: "This help centre leaves those fields empty and labels them confirmation-required. We do not invent keypad sequences.",
    },
    {
      q: "Will forwarding replace my voicemail?",
      a: "Often yes, for the conditions you divert. Record the current status codes first. Cancel only that condition afterwards. Putting voicemail back with a single code does not restore a previous mix of diverts.",
    },
    {
      q: "Does Telloya charge for the diverted leg?",
      a: "Your telephone provider may charge for the forwarded call as if you had dialled the Telloya number. Check the provider notes. Telloya plan minutes are separate and are agreed before a service starts.",
    },
    {
      q: "What if search cannot find my provider?",
      a: "Use the unsupported guidance on this page, then enquire. We confirm compatibility rather than asking you to guess codes from a similar brand.",
    },
  ],
  troubleshooting: [
    {
      title: "The code does nothing",
      body: "Dial from the line you want to divert, not from another handset. Turn off Wi-Fi calling if the provider's help says the network needs a mobile connection to accept the code. If the official page never listed that code, stop and confirm with the provider.",
    },
    {
      title: "Calls still reach voicemail",
      body: "A provider voicemail divert can outrank or replace a Telloya divert. Check status with the published enquiry code, cancel the voicemail-only divert, then set unanswered forwarding to your allocated Telloya number after Telloya says the test is ready.",
    },
    {
      title: "Every call disappears",
      body: "You may have set all-call forwarding. Cancel it with the published all-call cancel code, then restore unanswered forwarding only if that is what Telloya asked for.",
    },
    {
      title: "I need to undo a change",
      body: "Cancel only the condition you set, then confirm status. ##002# cancels every GSM divert and can remove unrelated business routing — use it only as an exceptional last resort. If you cannot restore voicemail, use the provider support link rather than a second experimental code.",
    },
  ],
  cta: {
    title: "Need Telloya to confirm your line?",
    description: "Enquire and we will check compatibility before anyone is asked to divert live calls. You can also request a personalised demonstration.",
    primary: { label: "Enquire about Telloya", href: "/enquire" },
    secondary: { label: "Request a personalised demo", href: "/enquire?intent=personalised-demo" },
  },
  supportCta: {
    heading: "Unable to forward your calls? We can help.",
    description:
      "Not all telephone providers or plans support call forwarding. If your provider doesn't support it, or you're having difficulty getting set up, speak to our team. We'll help you explore alternative telephone connection options designed around your business.",
    cta: "Talk to our team",
    href: "/enquire",
    note: "Alternative connection options are subject to availability and compatibility.",
  },
} as const
