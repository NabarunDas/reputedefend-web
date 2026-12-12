export const callForwardingLanding = {
  seo: {
    title: "UK Call Forwarding Help Centre",
    description: "Find your UK telephone provider, check call forwarding options and learn how to connect your business number to Telloya.",
  },
  hero: {
    eyebrow: "UK Call Forwarding Help Centre",
    title: "Connect your existing number to Telloya.",
    lead: "Find your telephone provider to check whether your plan supports missed-call forwarding and how to set it up. Our team can help if your service needs a different connection.",
  },
  safety: {
    title: "Before changing your settings",
    points: [
      "Confirm your plan allows forwarding for your intended business use, and check any call charges.",
      "Record your current forwarding destinations, ring time and voicemail settings so you can restore them later.",
      "Wait until Telloya confirms your assigned number is ready for a connection test.",
      "Follow your own provider's instructions. Only change the forwarding rule agreed with Telloya.",
      "If you use a forwarding code, replace the placeholder with your assigned Telloya number before dialling.",
      "Test the connection with our team and restore your original settings if the test does not work. Avoid clearing all forwarding rules, as this can remove unrelated business routing.",
    ],
  },
  categories: [
    { id: "mobile", title: "Mobile", lead: "Check your network and plan." },
    { id: "landline", title: "Home landline", lead: "Find instructions for your home telephone service." },
    { id: "business", title: "Business telephone", lead: "Use the forwarding settings for your business telephone system." },
    { id: "device", title: "Handset guides", lead: "Find the forwarding options on iPhone and Android." },
  ],
  methods: {
    title: "How call forwarding works",
    lead: "Keep your existing number and continue answering calls yourself wherever possible.",
    items: [
      { title: "Forward missed calls", kind: "Conditional", body: "Your phone rings first. If you cannot answer, the call can be redirected to Telloya. Some providers also let you forward calls when busy or unavailable." },
      { title: "Forward all calls", kind: "Unconditional", body: "Every incoming call goes directly to another number without ringing your phone. This is not our standard setup; only use it if agreed with our team." },
    ],
  },
  unsupported: {
    title: "What if my provider does not support forwarding?",
    lead: "You may still have other connection options. Our team will help you understand what is possible for your business.",
    points: [
      "Keep your existing number and settings unchanged while we explore options.",
      "Your provider can confirm whether another plan or business telephone service would support the connection you need.",
    ],
  },
  faq: [
    { q: "When should I enable call forwarding?", a: "Only when Telloya confirms your assigned number is ready for a connection test." },
    { q: "Which type of forwarding should I use?", a: "For the standard Telloya setup, use missed-call forwarding so your phone rings first. Other options depend on your provider and agreed setup." },
    { q: "Will my current plan support Telloya?", a: "It depends on your provider, plan and permitted business use. Check your provider's guide and ask our team if you are unsure." },
    { q: "What if I cannot find the right setting?", a: "Contact your telephone provider or our team. A forwarding setting on your phone may not be available on your plan." },
    { q: "Will forwarding replace my voicemail?", a: "It can replace voicemail for the calls you forward. Record the original settings and ask your provider how to restore them before changing anything." },
    { q: "Will I be charged for forwarded calls?", a: "Your telephone provider may charge for the call to your Telloya number or deduct it from your allowance. Telloya's plan minutes are separate." },
    { q: "What if my provider is not listed?", a: "Talk to our team. We can help you check your service and explore suitable connection options." },
  ],
  troubleshooting: [
    { title: "My forwarding setting is not working", body: "Check that you are using the correct telephone line and the method agreed with your provider. Contact our team if you need help." },
    { title: "Calls still go to voicemail", body: "Ask your provider to check the missed-call destination. Do not remove voicemail until you know how to restore it." },
    { title: "My phone no longer rings", body: "You may have enabled forwarding for all calls. Restore your previous setting and confirm that normal incoming calls ring again." },
    { title: "I need to undo a change", body: "Restore the original forwarding rule and voicemail settings you recorded. Contact your provider if you cannot restore your usual service." },
  ],
  cta: {
    title: "Let's find the right connection for your business.",
    description: "Speak to our team about your telephone setup or request a personalised demonstration of Telloya.",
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
