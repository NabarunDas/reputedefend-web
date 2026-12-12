// Customer-facing guides. Evidence and decisions are documented separately.\nimport type { ProviderGuide } from "./types"\n\nexport const providerGuides: readonly ProviderGuide[] = [
  {
    "slug": "ee",
    "name": "EE",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "ee",
      "everything everywhere",
      "bt mobile"
    ],
    "summary": "EE Business supports call diversion. On a personal contract, confirm that your intended business use is allowed. EE pay as you go is not suitable for external call forwarding.",
    "seoTitle": "EE call forwarding | Plans and setup",
    "seoDescription": "EE call forwarding: EE Business supports call diversion. On a personal contract, confirm that your intended business use is allowed. EE pay as you go is not suitable for external call forwarding. Find out how to connect your telephone to Telloya.",
    "intro": "Find out which EE plans can redirect missed calls to another telephone number.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Pay monthly",
        "compatibility": "restricted",
        "notes": "Call diversion is available on eligible contracts. Confirm business use and the exact settings with EE."
      },
      {
        "name": "Pay as you go",
        "compatibility": "unsupported",
        "notes": "EE's support team says a pay-monthly contract SIM is required for external call forwarding."
      },
      {
        "name": "EE Business",
        "compatibility": "supported",
        "notes": "EE Business documents forwarding to another UK number. Set it up on your handset."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "EE's standard voicemail number is 222. Ask EE how to restore your previous settings before changing a diversion.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "EE: help and guidance",
        "href": "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/"
      }
    ],
    "sources": [
      {
        "label": "EE Business: manage call diverts",
        "url": "https://business.ee.co.uk/help/ee-getting-started/manage-call-diverts/",
        "publisher": "EE",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "EE pay-monthly plan terms",
        "url": "https://ee.co.uk/help/terms-and-conditions/mobile/pay-monthly",
        "publisher": "EE",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "EE staff guidance on pay-as-you-go forwarding",
        "url": "https://community.ee.co.uk/t5/Pay-as-you-go/Call-forwarding/td-p/1356584",
        "publisher": "EE",
        "reviewed": "2026-12-12",
        "kind": "staff-forum",
        "published": "2024-02-13"
      }
    ],
    "relatedSlugs": [
      "iphone",
      "android",
      "bt-digital-voice",
      "lyca-mobile",
      "utility-warehouse"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Confirm your plan permits business call forwarding.",
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Ask EE for the unanswered-call setting and the exact steps to undo it.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "Follow the confirmed handset instructions.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "If you use EE pay as you go, speak to our team about other connection options."
  },
  {
    "slug": "o2",
    "name": "O2",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unverified",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "o2",
      "telefonica",
      "tesco host"
    ],
    "summary": "Check with O2 whether your plan permits missed-call forwarding to another UK number. Voicemail settings alone do not establish that this is available.",
    "seoTitle": "O2 call forwarding | Check your plan",
    "seoDescription": "O2 call forwarding: Check with O2 whether your plan permits missed-call forwarding to another UK number. Voicemail settings alone do not establish that this is available. Find out how to connect your telephone to Telloya.",
    "intro": "Check with O2 whether your plan permits missed-call forwarding to another UK number. Voicemail settings alone do not establish that this is available.",
    "recommendedForTelloya": "Speak to your provider and our team before changing your telephone settings.",
    "tariffs": [
      {
        "name": "Pay monthly",
        "compatibility": "unverified",
        "notes": "Ask O2 whether forwarding to an external number for business use is available."
      },
      {
        "name": "Pay as you go",
        "compatibility": "unverified",
        "notes": "Confirm availability and charges with O2."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "O2 voicemail uses 901. If you change any settings, ask O2 how to restore the original destinations.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Contact O2",
        "href": "https://www.o2.co.uk/help"
      }
    ],
    "sources": [
      {
        "label": "O2: iPhone voicemail settings",
        "url": "https://www.o2.co.uk/help/phones-sims-and-devices/apple/iphone-16-ios-26/basic-settings/set-up-voicemail",
        "publisher": "O2",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "O2: additional call charges",
        "url": "https://www.o2.co.uk/help/account/billing-and-usage/extra-charges-guide",
        "publisher": "O2",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "iphone",
      "android",
      "giffgaff",
      "tesco-mobile",
      "sky-mobile"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Ask your provider if your plan permits forwarding unanswered business calls to another UK number.",
      "Confirm the applicable charges and how to restore your current settings.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": null
  },
  {
    "slug": "vodafone",
    "name": "Vodafone",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "vodafone",
      "vf",
      "payg divert"
    ],
    "summary": "Vodafone supports forwarding to other UK numbers on eligible pay-monthly plans. Pay as you go only permits diversion to voicemail.",
    "seoTitle": "Vodafone call forwarding | Plans and setup",
    "seoDescription": "Vodafone call forwarding: Vodafone supports forwarding to other UK numbers on eligible pay-monthly plans. Pay as you go only permits diversion to voicemail. Find out how to connect your telephone to Telloya.",
    "intro": "Use Vodafone's missed-call forwarding option on a plan that permits your business use.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Pay monthly",
        "compatibility": "restricted",
        "notes": "External forwarding is available; check that your plan permits the intended business use."
      },
      {
        "name": "Pay as you go",
        "compatibility": "unsupported",
        "notes": "You can divert to voicemail only."
      },
      {
        "name": "Vodafone Business",
        "compatibility": "restricted",
        "notes": "Confirm the forwarding method and charges for your business plan."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": "**61*+44YOUR TELLOYA NUMBER WITHOUT LEADING 0#",
        "check": "*#61#",
        "cancel": "##61#",
        "confirmationRequired": false,
        "appliesTo": "Eligible pay-monthly plans only. Not PAYG. Confirm business use with Vodafone.",
        "notes": "Use your assigned Telloya number, not the placeholder."
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": "**67*+44YOUR TELLOYA NUMBER WITHOUT LEADING 0#",
        "check": "*#67#",
        "cancel": "##67#",
        "confirmationRequired": false,
        "appliesTo": "Eligible pay-monthly plans only. Not PAYG. Confirm business use with Vodafone.",
        "notes": "Only add this option if agreed with our team."
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": "**62*+44YOUR TELLOYA NUMBER WITHOUT LEADING 0#",
        "check": "*#62#",
        "cancel": "##62#",
        "confirmationRequired": false,
        "appliesTo": "Eligible pay-monthly plans only. Not PAYG. Confirm business use with Vodafone.",
        "notes": "Only add this option if agreed with our team."
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": "**21*+44YOUR TELLOYA NUMBER WITHOUT LEADING 0#",
        "check": "*#21#",
        "cancel": "##21#",
        "confirmationRequired": false,
        "appliesTo": "Eligible pay-monthly plans only. Not PAYG. Confirm business use with Vodafone.",
        "notes": "Not the standard Telloya setup. Only use if agreed with our team."
      }
    ],
    "voicemail": "1211 restores Vodafone's usual voicemail service; it does not restore custom forwarding settings.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Vodafone: help and guidance",
        "href": "https://www.vodafone.co.uk/help/mobile/how-do-i-manage-call-diverts"
      }
    ],
    "sources": [
      {
        "label": "Vodafone: manage call diverts",
        "url": "https://www.vodafone.co.uk/help/mobile/how-do-i-manage-call-diverts",
        "publisher": "Vodafone",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "Vodafone Business: terms and conditions",
        "url": "https://www.vodafone.co.uk/terms-and-conditions-business/Business/buying-with-vodafone/buying-online/important-information/",
        "publisher": "Vodafone",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "voxi",
      "talkmobile",
      "asda-mobile",
      "lebara",
      "iphone",
      "android"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Confirm your plan allows external forwarding for your business.",
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "Use the missed-call code below from your Vodafone line. Enter +44 followed by the remaining digits of your Telloya number, without the first 0 or another +44.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Cancel unanswered forwarding with ##61#. Restore the previous destination and ring time. ##002# clears all diversions, so use it only if you intend to reset every forwarding rule.",
    "unsupportedGuidance": "Pay as you go cannot forward to Telloya. Phone settings do not override this restriction."
  },
  {
    "slug": "three",
    "name": "Three",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unverified",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "three",
      "3uk",
      "three mobile"
    ],
    "summary": "Ask Three to confirm whether your particular plan permits missed-call forwarding and business use.",
    "seoTitle": "Three call forwarding | Check your plan",
    "seoDescription": "Three call forwarding: Ask Three to confirm whether your particular plan permits missed-call forwarding and business use. Find out how to connect your telephone to Telloya.",
    "intro": "Ask Three to confirm whether your particular plan permits missed-call forwarding and business use.",
    "recommendedForTelloya": "Speak to your provider and our team before changing your telephone settings.",
    "tariffs": [
      {
        "name": "Three service",
        "compatibility": "unverified",
        "notes": "Ask Three to confirm whether your particular plan permits missed-call forwarding and business use."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Three support",
        "href": "https://www.three.co.uk/support"
      }
    ],
    "sources": [],
    "relatedSlugs": [
      "iphone",
      "android",
      "id-mobile",
      "smarty"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Contact Three for the missed-call setting and its cancellation instructions.",
      "Check the cost of forwarding to a UK number.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": null
  },
  {
    "slug": "giffgaff",
    "name": "giffgaff",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unsupported",
    "hostNetwork": "O2",
    "successorSlug": null,
    "searchTerms": [
      "giffgaff",
      "giff gaff",
      "o2 mvno"
    ],
    "summary": "giffgaff offers call forwarding, but its consumer terms limit use to personal, non-commercial purposes. It is not a standard Telloya business connection.",
    "seoTitle": "giffgaff call forwarding | Connection options",
    "seoDescription": "giffgaff call forwarding: giffgaff offers call forwarding, but its consumer terms limit use to personal, non-commercial purposes. It is not a standard Telloya business connection. Find out how to connect your telephone to Telloya.",
    "intro": "giffgaff offers call forwarding, but its consumer terms limit use to personal, non-commercial purposes. It is not a standard Telloya business connection.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "giffgaff service",
        "compatibility": "unsupported",
        "notes": "Technical forwarding is available, but the consumer service is for personal use only."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Keep your existing voicemail settings. giffgaff can help if you need to change them.",
    "charges": "giffgaff includes eligible UK forwarding in its plan allowance. The personal-use restriction still applies.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "giffgaff: help and guidance",
        "href": "https://help.giffgaff.com/en/articles/240687-how-to-manage-call-forwarding-on-your-phone"
      }
    ],
    "sources": [
      {
        "label": "giffgaff: manage call forwarding",
        "url": "https://help.giffgaff.com/en/articles/240687-how-to-manage-call-forwarding-on-your-phone",
        "publisher": "giffgaff",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "giffgaff: terms and fair use",
        "url": "https://www.giffgaff.com/terms",
        "publisher": "giffgaff",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "o2",
      "iphone",
      "android"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Keep your current telephone settings unchanged.",
      "Talk to Telloya about alternative connection options."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "smarty",
    "name": "SMARTY",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unsupported",
    "hostNetwork": "Three",
    "successorSlug": null,
    "searchTerms": [
      "smarty",
      "three mvno"
    ],
    "summary": "SMARTY offers call forwarding for personal use. Its service is intended for consumers, not business accounts, so we do not recommend it for a Telloya business connection.",
    "seoTitle": "SMARTY call forwarding | Connection options",
    "seoDescription": "SMARTY call forwarding: SMARTY offers call forwarding for personal use. Its service is intended for consumers, not business accounts, so we do not recommend it for a Telloya business connection. Find out how to connect your telephone to Telloya.",
    "intro": "SMARTY offers call forwarding for personal use. Its service is intended for consumers, not business accounts, so we do not recommend it for a Telloya business connection.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "SMARTY service",
        "compatibility": "unsupported",
        "notes": "Personal-use service; confirm an appropriate business connection with our team."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Keep your existing plan unchanged. Ask SMARTY about personal-use forwarding charges if needed.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "SMARTY: help and guidance",
        "href": "https://help.smarty.co.uk/en/articles/1112781-business-plans-with-smarty"
      }
    ],
    "sources": [
      {
        "label": "SMARTY: business plans and personal use",
        "url": "https://help.smarty.co.uk/en/articles/1112781-business-plans-with-smarty",
        "publisher": "SMARTY",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "SMARTY: call forwarding",
        "url": "https://help.smarty.co.uk/en/articles/1463317-setting-up-call-forwarding",
        "publisher": "SMARTY",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "three",
      "iphone",
      "android"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Keep your current telephone settings unchanged.",
      "Talk to Telloya about alternative connection options."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "tesco-mobile",
    "name": "Tesco Mobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": "O2",
    "successorSlug": null,
    "searchTerms": [
      "tesco",
      "tesco mobile"
    ],
    "summary": "Tesco Mobile's pay-monthly terms say call forwarding is not available. Check with Tesco Mobile if you have a pay-as-you-go plan.",
    "seoTitle": "Tesco Mobile call forwarding | Plans and setup",
    "seoDescription": "Tesco Mobile call forwarding: Tesco Mobile's pay-monthly terms say call forwarding is not available. Check with Tesco Mobile if you have a pay-as-you-go plan. Find out how to connect your telephone to Telloya.",
    "intro": "Tesco Mobile's pay-monthly terms say call forwarding is not available. Check with Tesco Mobile if you have a pay-as-you-go plan.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Pay monthly",
        "compatibility": "unsupported",
        "notes": "Call forwarding is not available under the published service terms."
      },
      {
        "name": "Pay as you go",
        "compatibility": "unverified",
        "notes": "Ask Tesco Mobile about external forwarding and permitted use."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Tesco Mobile: help and guidance",
        "href": "https://www.tescomobile.com/terms-and-conditions"
      }
    ],
    "sources": [
      {
        "label": "Tesco Mobile: pay-monthly terms",
        "url": "https://www.tescomobile.com/terms-and-conditions",
        "publisher": "Tesco Mobile",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "o2",
      "iphone",
      "android"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Leave your existing telephone settings unchanged.",
      "If you use pay as you go, ask Tesco Mobile about your specific plan.",
      "Talk to Telloya about other connection options."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "sky-mobile",
    "name": "Sky Mobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": "O2",
    "successorSlug": null,
    "searchTerms": [
      "sky",
      "sky mobile"
    ],
    "summary": "Sky Mobile documents charges for forwarded calls, but its consumer plans are intended for personal use. Confirm a suitable business connection before changing settings.",
    "seoTitle": "Sky Mobile call forwarding | Plans and setup",
    "seoDescription": "Sky Mobile call forwarding: Sky Mobile documents charges for forwarded calls, but its consumer plans are intended for personal use. Confirm a suitable business connection before changing settings. Find out how to connect your telephone to Telloya.",
    "intro": "Sky Mobile and Sky Talk home telephone services are different. This guide is for your mobile SIM.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Sky Mobile service",
        "compatibility": "restricted",
        "notes": "Consumer plans are intended for personal use. Ask Sky whether your intended business use is permitted."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Sky says forwarded calls are charged in the same way as a call from your mobile to the destination number.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Sky Mobile: help and guidance",
        "href": "https://www.sky.com/help/articles/data-calls-and-texts"
      }
    ],
    "sources": [
      {
        "label": "Sky Mobile: data, calls and texts",
        "url": "https://www.sky.com/help/articles/data-calls-and-texts",
        "publisher": "Sky",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "Sky Mobile: fair usage policy",
        "url": "https://www.sky.com/help/sky-mobile/data-calls-and-texts-mobile/mobile-data/mobile-usage-and-charges/articles/sky-mobile-fair-usage-policy",
        "publisher": "Sky",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "o2",
      "iphone",
      "android"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Check your plan and intended business use with Sky Mobile.",
      "Ask for the correct missed-call forwarding method, if permitted, and the way to undo it.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "id-mobile",
    "name": "iD Mobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": "Three",
    "successorSlug": null,
    "searchTerms": [
      "id mobile",
      "idmobile",
      "three mvno"
    ],
    "summary": "iD Mobile lists forwarding to standard UK numbers in its call-charge information. Ask iD to confirm business use and missed-call setup for your plan.",
    "seoTitle": "iD Mobile call forwarding | Plans and setup",
    "seoDescription": "iD Mobile call forwarding: iD Mobile lists forwarding to standard UK numbers in its call-charge information. Ask iD to confirm business use and missed-call setup for your plan. Find out how to connect your telephone to Telloya.",
    "intro": "iD Mobile lists forwarding to standard UK numbers in its call-charge information. Ask iD to confirm business use and missed-call setup for your plan.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "iD Mobile service",
        "compatibility": "restricted",
        "notes": "iD Mobile lists forwarding to standard UK numbers in its call-charge information. Ask iD to confirm business use and missed-call setup for your plan."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "iD Mobile says standard UK forwarded calls use your allowance. Confirm the rating of your assigned Telloya number.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "iD Mobile: help and guidance",
        "href": "https://www.idmobile.co.uk/help-and-support/out-of-plan-charges"
      }
    ],
    "sources": [
      {
        "label": "iD Mobile: out-of-plan charges",
        "url": "https://www.idmobile.co.uk/help-and-support/out-of-plan-charges",
        "publisher": "iD Mobile",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "three"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Confirm business use is allowed on your iD plan.",
      "Ask iD Mobile how to set and cancel unanswered forwarding.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "voxi",
    "name": "VOXI",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unsupported",
    "hostNetwork": "Vodafone",
    "successorSlug": null,
    "searchTerms": [
      "voxi",
      "vodafone mvno"
    ],
    "summary": "VOXI's acceptable use policy restricts business use and use of call-forwarding services. Speak to us about a different business connection.",
    "seoTitle": "VOXI call forwarding | Connection options",
    "seoDescription": "VOXI call forwarding: VOXI's acceptable use policy restricts business use and use of call-forwarding services. Speak to us about a different business connection. Find out how to connect your telephone to Telloya.",
    "intro": "VOXI's acceptable use policy restricts business use and use of call-forwarding services. Speak to us about a different business connection.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "VOXI service",
        "compatibility": "unsupported",
        "notes": "The consumer terms are not suitable for a standard Telloya business connection."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "VOXI: help and guidance",
        "href": "https://www.voxi.co.uk/terms-conditions"
      }
    ],
    "sources": [
      {
        "label": "VOXI: terms and acceptable use policy",
        "url": "https://www.voxi.co.uk/terms-conditions",
        "publisher": "VOXI",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "vodafone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Keep your current telephone settings unchanged.",
      "Talk to Telloya about alternative connection options."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "talkmobile",
    "name": "Talkmobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unsupported",
    "hostNetwork": "Vodafone",
    "successorSlug": null,
    "searchTerms": [
      "talkmobile",
      "talk mobile"
    ],
    "summary": "Talkmobile excludes call diversion unless separately agreed and restricts its consumer service to personal use.",
    "seoTitle": "Talkmobile call forwarding | Connection options",
    "seoDescription": "Talkmobile call forwarding: Talkmobile excludes call diversion unless separately agreed and restricts its consumer service to personal use. Find out how to connect your telephone to Telloya.",
    "intro": "Talkmobile excludes call diversion unless separately agreed and restricts its consumer service to personal use.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "Talkmobile service",
        "compatibility": "unsupported",
        "notes": "Talkmobile excludes call diversion unless separately agreed and restricts its consumer service to personal use."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Talkmobile: help and guidance",
        "href": "https://talkmobile.co.uk/t-and-c-december-2024"
      }
    ],
    "sources": [
      {
        "label": "Talkmobile: service terms",
        "url": "https://talkmobile.co.uk/t-and-c-december-2024",
        "publisher": "Talkmobile",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "Talkmobile: acceptable use policy",
        "url": "https://talkmobile.co.uk/acceptable-use-policy",
        "publisher": "Talkmobile",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "vodafone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Keep your current telephone settings unchanged.",
      "Talk to Telloya about alternative connection options."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "asda-mobile",
    "name": "Asda Mobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unverified",
    "hostNetwork": "Vodafone",
    "successorSlug": null,
    "searchTerms": [
      "asda",
      "asda mobile"
    ],
    "summary": "Ask Asda Mobile to confirm whether your service supports forwarding missed business calls to another UK number.",
    "seoTitle": "Asda Mobile call forwarding | Check your plan",
    "seoDescription": "Asda Mobile call forwarding: Ask Asda Mobile to confirm whether your service supports forwarding missed business calls to another UK number. Find out how to connect your telephone to Telloya.",
    "intro": "Ask Asda Mobile to confirm whether your service supports forwarding missed business calls to another UK number.",
    "recommendedForTelloya": "Speak to your provider and our team before changing your telephone settings.",
    "tariffs": [
      {
        "name": "Asda Mobile service",
        "compatibility": "unverified",
        "notes": "Ask Asda Mobile to confirm whether your service supports forwarding missed business calls to another UK number."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Asda Mobile support and terms",
        "href": "https://www.asdamobile.com/support/terms-and-conditions"
      }
    ],
    "sources": [],
    "relatedSlugs": [
      "vodafone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Ask your provider if your plan permits forwarding unanswered business calls to another UK number.",
      "Confirm the applicable charges and how to restore your current settings.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": null
  },
  {
    "slug": "lebara",
    "name": "Lebara",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "unsupported",
    "hostNetwork": "Vodafone",
    "successorSlug": null,
    "searchTerms": [
      "lebara"
    ],
    "summary": "Lebara UK's help centre says call forwarding is currently unavailable. You can keep your existing voicemail while we explore another connection option.",
    "seoTitle": "Lebara call forwarding | Connection options",
    "seoDescription": "Lebara call forwarding: Lebara UK's help centre says call forwarding is currently unavailable. You can keep your existing voicemail while we explore another connection option. Find out how to connect your telephone to Telloya.",
    "intro": "Lebara UK's help centre says call forwarding is currently unavailable. You can keep your existing voicemail while we explore another connection option.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "Lebara service",
        "compatibility": "unsupported",
        "notes": "Lebara UK's help centre says call forwarding is currently unavailable. You can keep your existing voicemail while we explore another connection option."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Lebara voicemail can be accessed through 121. Leave it unchanged unless your provider advises otherwise.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Lebara: help and guidance",
        "href": "https://www.lebara.co.uk/en/help.html"
      }
    ],
    "sources": [
      {
        "label": "Lebara UK: help and FAQs",
        "url": "https://www.lebara.co.uk/en/help.html",
        "publisher": "Lebara",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "vodafone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Keep your current telephone settings unchanged.",
      "Talk to Telloya about alternative connection options."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "lyca-mobile",
    "name": "Lyca Mobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": "EE",
    "successorSlug": null,
    "searchTerms": [
      "lyca",
      "lycamobile",
      "lyca mobile"
    ],
    "summary": "Lyca Mobile's terms restrict use for forwarding services and commercial exploitation. Ask Lyca whether your intended business use is permitted before making any changes.",
    "seoTitle": "Lyca Mobile call forwarding | Plans and setup",
    "seoDescription": "Lyca Mobile call forwarding: Lyca Mobile's terms restrict use for forwarding services and commercial exploitation. Ask Lyca whether your intended business use is permitted before making any changes. Find out how to connect your telephone to Telloya.",
    "intro": "Lyca Mobile's terms restrict use for forwarding services and commercial exploitation. Ask Lyca whether your intended business use is permitted before making any changes.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Lyca Mobile service",
        "compatibility": "restricted",
        "notes": "Lyca Mobile's terms restrict use for forwarding services and commercial exploitation. Ask Lyca whether your intended business use is permitted before making any changes."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Lyca Mobile: help and guidance",
        "href": "https://www.lycamobile.co.uk/en/termscondition/"
      }
    ],
    "sources": [
      {
        "label": "Lyca Mobile UK: terms",
        "url": "https://www.lycamobile.co.uk/en/termscondition/",
        "publisher": "Lyca Mobile",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "ee"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Contact Lyca Mobile about your specific plan and intended business use.",
      "Speak to Telloya about alternative connection options if your plan cannot be used."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "utility-warehouse",
    "name": "Utility Warehouse",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "utility warehouse",
      "uw mobile",
      "utilitywarehouse"
    ],
    "summary": "Utility Warehouse has separate mobile and digital home phone services. The correct forwarding method depends on which service you have.",
    "seoTitle": "Utility Warehouse call forwarding | Plans and setup",
    "seoDescription": "Utility Warehouse call forwarding: Utility Warehouse has separate mobile and digital home phone services. The correct forwarding method depends on which service you have. Find out how to connect your telephone to Telloya.",
    "intro": "Utility Warehouse has separate mobile and digital home phone services. The correct forwarding method depends on which service you have.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Mobile",
        "compatibility": "unverified",
        "notes": "Ask UW about missed-call forwarding and permitted business use."
      },
      {
        "name": "Digital home phone",
        "compatibility": "restricted",
        "notes": "UW publishes calling features for digital home phones; confirm your plan and setup with UW."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Utility Warehouse: help and guidance",
        "href": "https://help.uw.co.uk/article/calling-features-on-digital-home-phone-voip"
      }
    ],
    "sources": [
      {
        "label": "UW: digital home phone calling features",
        "url": "https://help.uw.co.uk/article/calling-features-on-digital-home-phone-voip",
        "publisher": "Utility Warehouse",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "ee"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Confirm whether you use UW Mobile or Digital Home Phone.",
      "Ask UW which missed-call forwarding option and business-use conditions apply.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "Restore the settings you recorded before the test, including voicemail. If you cannot restore them, contact your telephone provider.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "bt-digital-voice",
    "name": "BT Digital Voice",
    "category": "landline",
    "serviceType": "Home telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "bt",
      "digital voice",
      "bt home phone",
      "call minder"
    ],
    "summary": "BT Digital Voice includes call diversion, including calls you do not answer. Check whether your home phone plan allows your intended business use.",
    "seoTitle": "BT Digital Voice call forwarding | Plans and setup",
    "seoDescription": "BT Digital Voice call forwarding: BT Digital Voice includes call diversion, including calls you do not answer. Check whether your home phone plan allows your intended business use. Find out how to connect your telephone to Telloya.",
    "intro": "BT Digital Voice includes call diversion, including calls you do not answer. Check whether your home phone plan allows your intended business use.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Digital Voice home phone",
        "compatibility": "restricted",
        "notes": "Call diversion is included. Confirm permitted use and destination charges."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": "*61*YOUR TELLOYA NUMBER#",
        "check": "*#61#",
        "cancel": "#61#",
        "confirmationRequired": false,
        "appliesTo": "BT Digital Voice home telephone, where your plan permits the intended use.",
        "notes": "Use your assigned Telloya number, not the placeholder."
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": "*67*YOUR TELLOYA NUMBER#",
        "check": "*#67#",
        "cancel": "#67#",
        "confirmationRequired": false,
        "appliesTo": "BT Digital Voice home telephone, where your plan permits the intended use.",
        "notes": "Only add this option if agreed with our team."
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": "*21*YOUR TELLOYA NUMBER#",
        "check": "*#21#",
        "cancel": "#21#",
        "confirmationRequired": false,
        "appliesTo": "BT Digital Voice home telephone, where your plan permits the intended use.",
        "notes": "Not the standard Telloya setup. Only use if agreed with our team."
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "BT includes the diversion feature. Calls to some BT destinations are free; other destinations are billed at the applicable call rate or use your call package.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "BT Digital Voice: help and guidance",
        "href": "https://www.bt.com/help/landline/all-about-call-diversion"
      }
    ],
    "sources": [
      {
        "label": "BT: call diversion",
        "url": "https://www.bt.com/help/landline/all-about-call-diversion",
        "publisher": "BT",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "bt-business",
      "virgin-media",
      "iphone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "From your Digital Voice handset, use the missed-call code below. BT forwards unanswered calls after 15 seconds.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Dial #61# to switch off unanswered forwarding, then restore your original destination and voicemail. Check with *#61#.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "bt-business",
    "name": "BT Business",
    "category": "business",
    "serviceType": "Business telephone system",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "bt business",
      "digital voice for business",
      "call director",
      "cloud voice"
    ],
    "summary": "BT Business supports call diversion on eligible phone lines. Digital Voice for Business and other telephone systems have their own controls.",
    "seoTitle": "BT Business call forwarding | Plans and setup",
    "seoDescription": "BT Business call forwarding: BT Business supports call diversion on eligible phone lines. Digital Voice for Business and other telephone systems have their own controls. Find out how to connect your telephone to Telloya.",
    "intro": "BT Business supports call diversion on eligible phone lines. Digital Voice for Business and other telephone systems have their own controls.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Traditional business phone line",
        "compatibility": "supported",
        "notes": "Call diversion is an optional feature; check that it is enabled."
      },
      {
        "name": "Digital Voice for Business",
        "compatibility": "restricted",
        "notes": "Use Call Director settings for your product."
      },
      {
        "name": "Other BT Business systems",
        "compatibility": "unverified",
        "notes": "Ask BT which forwarding method applies."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": "*61*YOUR TELLOYA NUMBER#",
        "check": "*#61#",
        "cancel": "#61#",
        "confirmationRequired": false,
        "appliesTo": "Traditional BT Business phone lines with the Call Diversion feature only.",
        "notes": "Use your assigned Telloya number, not the placeholder."
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": "*67*YOUR TELLOYA NUMBER#",
        "check": "*#67#",
        "cancel": "#67#",
        "confirmationRequired": false,
        "appliesTo": "Traditional BT Business phone lines with the Call Diversion feature only.",
        "notes": "Only add this option if agreed with our team."
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": "*21*YOUR TELLOYA NUMBER#",
        "check": "*#21#",
        "cancel": "#21#",
        "confirmationRequired": false,
        "appliesTo": "Traditional BT Business phone lines with the Call Diversion feature only.",
        "notes": "Not the standard Telloya setup. Only use if agreed with our team."
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "BT Business: help and guidance",
        "href": "https://business.bt.com/help/article/using-call-diversion-to-forward-calls/"
      }
    ],
    "sources": [
      {
        "label": "BT Business: phone-line call diversion",
        "url": "https://business.bt.com/help/article/using-call-diversion-to-forward-calls/",
        "publisher": "BT Business",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      },
      {
        "label": "BT Business: Digital Voice for Business Call Director",
        "url": "https://business.bt.com/help/article/call-forwarding-on-digital-voice-for-business/",
        "publisher": "BT Business",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "bt-digital-voice",
      "eight-x-eight",
      "gamma"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Identify your BT Business telephone product.",
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "For an eligible traditional line, use the missed-call code below. For Digital Voice for Business, ask your administrator to configure Call Director.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "For traditional lines, dial #61# to remove the unanswered rule, then restore its previous destination. For digital services, restore the original rule in the administration portal.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "virgin-media",
    "name": "Virgin Media",
    "category": "landline",
    "serviceType": "Home telephone service",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "virgin",
      "virgin media",
      "cable landline"
    ],
    "summary": "Virgin Media's home phone call diversion service redirects all incoming calls. Missed-call-only forwarding is not established in its published instructions.",
    "seoTitle": "Virgin Media call forwarding | Plans and setup",
    "seoDescription": "Virgin Media call forwarding: Virgin Media's home phone call diversion service redirects all incoming calls. Missed-call-only forwarding is not established in its published instructions. Find out how to connect your telephone to Telloya.",
    "intro": "Virgin Media's home phone call diversion service redirects all incoming calls. Missed-call-only forwarding is not established in its published instructions.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Virgin Media service",
        "compatibility": "restricted",
        "notes": "Optional all-call diversion; not the standard Telloya setup."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "The standard voicemail service may not be available while all-call diversion is enabled. Ask Virgin Media about restoring it.",
    "charges": "Virgin Media charges for its optional call diversion feature. Check the current monthly fee and call charges with Virgin Media.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Virgin Media: help and guidance",
        "href": "https://www.virginmedia.com/help/landline/set-up-call-diversion"
      }
    ],
    "sources": [
      {
        "label": "Virgin Media: landline call diversion",
        "url": "https://www.virginmedia.com/help/landline/set-up-call-diversion",
        "publisher": "Virgin Media",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "bt-digital-voice",
      "virgin-mobile",
      "iphone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Ask Virgin Media whether your line can forward only unanswered calls.",
      "If it cannot, contact Telloya before changing your settings. All-call diversion stops your phone ringing.",
      "If an alternative all-call setup is agreed, dial 1765 from your Virgin Media landline to check your area colour and follow the provider's instructions."
    ],
    "restoration": "For an existing all-call diversion, Virgin Media says to use #21# in Green, Blue, Yellow or Purple areas, or #70 in Red areas. Cancellation can take up to 24 hours. Restore your previous voicemail settings and confirm incoming calls ring normally.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "eight-x-eight",
    "name": "8x8",
    "category": "business",
    "serviceType": "Business telephone system",
    "directoryStatus": "active",
    "compatibility": "supported",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "8x8",
      "eight by eight",
      "hosted voice"
    ],
    "summary": "8x8 Work includes rules for calls that are not answered, subject to your edition and permissions.",
    "seoTitle": "8x8 call forwarding | Setup guide",
    "seoDescription": "8x8 call forwarding: 8x8 Work includes rules for calls that are not answered, subject to your edition and permissions. Find out how to connect your telephone to Telloya.",
    "intro": "8x8 Work includes rules for calls that are not answered, subject to your edition and permissions.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "8x8 service",
        "compatibility": "supported",
        "notes": "X Series and supported Virtual Office editions have configurable no-answer rules."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "8x8: help and guidance",
        "href": "https://help.8x8.com/documentation/docs/set-up-call-forwarding"
      }
    ],
    "sources": [
      {
        "label": "8x8 Work: set up call forwarding",
        "url": "https://help.8x8.com/documentation/docs/set-up-call-forwarding",
        "publisher": "8x8",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "gamma",
      "3cx",
      "bt-business"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Ask your administrator to confirm external-number forwarding is allowed.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "In 8x8 Work for Desktop, open Settings, then Account settings. In the browser, find the call forwarding rules and select the unanswered-call rule.",
      "Set the agreed timeout and destination, then save. Keep the always-forward rule unchanged.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Return to Account settings and restore the original unanswered-call rule and destination.",
    "unsupportedGuidance": null
  },
  {
    "slug": "gamma",
    "name": "Gamma",
    "category": "business",
    "serviceType": "Business telephone system",
    "directoryStatus": "active",
    "compatibility": "supported",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "gamma",
      "horizon",
      "horizon voice"
    ],
    "summary": "Gamma Horizon offers no-answer forwarding through its call handling settings. Your administrator or provider can confirm the feature on your account.",
    "seoTitle": "Gamma call forwarding | Setup guide",
    "seoDescription": "Gamma call forwarding: Gamma Horizon offers no-answer forwarding through its call handling settings. Your administrator or provider can confirm the feature on your account. Find out how to connect your telephone to Telloya.",
    "intro": "Gamma Horizon offers no-answer forwarding through its call handling settings. Your administrator or provider can confirm the feature on your account.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Gamma service",
        "compatibility": "supported",
        "notes": "Horizon users with access to incoming call handling; other products may differ."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Gamma: help and guidance",
        "href": "https://www.gamma.co.uk/wp-content/uploads/2020/05/Horizon-End-User-Guide-V2.0.pdf"
      }
    ],
    "sources": [
      {
        "label": "Gamma Horizon: user call handling guide",
        "url": "https://www.gamma.co.uk/wp-content/uploads/2020/05/Horizon-End-User-Guide-V2.0.pdf",
        "publisher": "Gamma",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "eight-x-eight",
      "3cx",
      "bt-business"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Ask your Gamma partner or administrator to confirm the feature and external destination.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "In the Horizon portal, open Call Setup and Incoming Call Handling. Find the option for calls you do not answer after a specified number of rings.",
      "Choose the agreed external number and ring count, save and test the route.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Restore the original no-answer destination and ring count in Horizon and save.",
    "unsupportedGuidance": null
  },
  {
    "slug": "3cx",
    "name": "3CX",
    "category": "business",
    "serviceType": "Business telephone system",
    "directoryStatus": "active",
    "compatibility": "supported",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "3cx",
      "pbx"
    ],
    "summary": "3CX can route unanswered extension calls to another number using status-based forwarding rules. Your administrator should confirm the external route.",
    "seoTitle": "3CX call forwarding | Setup guide",
    "seoDescription": "3CX call forwarding: 3CX can route unanswered extension calls to another number using status-based forwarding rules. Your administrator should confirm the external route. Find out how to connect your telephone to Telloya.",
    "intro": "3CX can route unanswered extension calls to another number using status-based forwarding rules. Your administrator should confirm the external route.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "3CX service",
        "compatibility": "supported",
        "notes": "3CX extensions with appropriate external calling permissions."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "3CX: help and guidance",
        "href": "https://www.3cx.com/user-manual/call-forwarding/"
      }
    ],
    "sources": [
      {
        "label": "3CX: call forwarding rules",
        "url": "https://www.3cx.com/user-manual/call-forwarding/",
        "publisher": "3CX",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "eight-x-eight",
      "gamma",
      "bt-business"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Ask your administrator to confirm the extension, status and external-number permission.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "In the 3CX Web Client, open Settings and Call Forwarding. Select the relevant status and find the unanswered-call rule.",
      "Set the agreed ring time and external destination. Save the rule; leave other status and queue rules unchanged.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Restore the original rule for the same extension and status. Ask your administrator to check that the business number still routes correctly.",
    "unsupportedGuidance": null
  },
  {
    "slug": "iphone",
    "name": "iPhone",
    "category": "device",
    "serviceType": "Phone settings",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "iphone",
      "ios",
      "apple",
      "call forwarding settings"
    ],
    "summary": "The iPhone Call Forwarding switch redirects all calls. For missed-call forwarding, follow your telephone provider's instructions.",
    "seoTitle": "iPhone call forwarding | Plans and setup",
    "seoDescription": "iPhone call forwarding: The iPhone Call Forwarding switch redirects all calls. For missed-call forwarding, follow your telephone provider's instructions. Find out how to connect your telephone to Telloya.",
    "intro": "The iPhone Call Forwarding switch redirects all calls. For missed-call forwarding, follow your telephone provider's instructions.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "iPhone service",
        "compatibility": "restricted",
        "notes": "Availability depends on the SIM, plan and provider."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "iPhone: help and guidance",
        "href": "https://support.apple.com/en-gb/guide/personal-safety/ips07e9f4def/web"
      }
    ],
    "sources": [
      {
        "label": "Apple: review forwarding settings",
        "url": "https://support.apple.com/en-gb/guide/personal-safety/ips07e9f4def/web",
        "publisher": "Apple",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "android",
      "ee",
      "o2",
      "vodafone",
      "giffgaff"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Find your mobile provider in the directory.",
      "For all-call forwarding only, newer iOS versions use Settings, Apps, Phone, Call Forwarding. Older versions may show Phone directly in Settings.",
      "Leave this switch unchanged for a normal Telloya missed-call setup. Ask your provider for the conditional option.",
      "Wait until Telloya confirms your number is ready for a connection test."
    ],
    "restoration": "If you changed the all-call switch, return to the same settings and restore its previous value. Ask your provider to restore any changed conditional rules.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "android",
    "name": "Android",
    "category": "device",
    "serviceType": "Phone settings",
    "directoryStatus": "active",
    "compatibility": "restricted",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "android",
      "samsung",
      "pixel",
      "call forwarding settings"
    ],
    "summary": "Many Android phones have a missed-call forwarding setting. Whether it works depends on your telephone provider and plan.",
    "seoTitle": "Android call forwarding | Plans and setup",
    "seoDescription": "Android call forwarding: Many Android phones have a missed-call forwarding setting. Whether it works depends on your telephone provider and plan. Find out how to connect your telephone to Telloya.",
    "intro": "Many Android phones have a missed-call forwarding setting. Whether it works depends on your telephone provider and plan.",
    "recommendedForTelloya": "Use missed-call forwarding, where your plan permits it, so your phone still rings first.",
    "tariffs": [
      {
        "name": "Android service",
        "compatibility": "restricted",
        "notes": "Device settings vary. They cannot override network or plan restrictions."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Forwarding may replace voicemail for the selected calls. Keep your original settings so you can restore them.",
    "charges": "Ask your provider whether calls forwarded to your assigned Telloya number are included in your plan or charged separately.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Android: help and guidance",
        "href": "https://www.samsung.com/uk/support/mobile-devices/how-do-i-use-the-call-functions-on-my-device/"
      }
    ],
    "sources": [
      {
        "label": "Samsung UK: phone call functions",
        "url": "https://www.samsung.com/uk/support/mobile-devices/how-do-i-use-the-call-functions-on-my-device/",
        "publisher": "Samsung",
        "reviewed": "2026-12-12",
        "kind": "official-help"
      }
    ],
    "relatedSlugs": [
      "iphone",
      "giffgaff",
      "ee",
      "o2",
      "vodafone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Confirm that your provider allows missed-call forwarding for your intended use.",
      "Record your existing forwarding destinations, ring time and voicemail settings before making any changes.",
      "Wait until Telloya confirms your number is ready for a connection test.",
      "On many Samsung Galaxy phones, open Phone, then the three-dot menu, Settings, Supplementary services and Call forwarding. Select your SIM if asked.",
      "Choose forwarding when unanswered, if available, and enter the number agreed with Telloya. Leave always-forward unchanged.",
      "Make a test call from another phone with Telloya's guidance. Check that your phone rings first and an unanswered call reaches the agreed destination."
    ],
    "restoration": "Reopen the same rule and restore the previous destination, rather than clearing every setting.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "orange",
    "name": "Orange UK",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "legacy",
    "compatibility": "unsupported",
    "hostNetwork": null,
    "successorSlug": "ee",
    "searchTerms": [
      "orange",
      "orange uk",
      "ee legacy"
    ],
    "summary": "Orange UK is no longer an active mobile brand. If your service moved to EE, use the EE guide; otherwise check your current provider.",
    "seoTitle": "Orange UK call forwarding | Connection options",
    "seoDescription": "Orange UK call forwarding: Orange UK is no longer an active mobile brand. If your service moved to EE, use the EE guide; otherwise check your current provider. Find out how to connect your telephone to Telloya.",
    "intro": "Orange UK is no longer an active mobile brand. If your service moved to EE, use the EE guide; otherwise check your current provider.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "Orange UK service",
        "compatibility": "unsupported",
        "notes": "Orange UK is no longer an active mobile brand. If your service moved to EE, use the EE guide; otherwise check your current provider."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Use the voicemail instructions for your current provider.",
    "charges": "Charges depend on your current provider.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Find your current provider",
        "href": "/call-forwarding"
      }
    ],
    "sources": [],
    "relatedSlugs": [
      "ee",
      "t-mobile"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Check your latest bill or SIM account to identify your current provider.",
      "Open the guide for that provider or contact our team."
    ],
    "restoration": "Ask your current provider to confirm and restore your existing telephone settings.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "t-mobile",
    "name": "T-Mobile UK",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "legacy",
    "compatibility": "unsupported",
    "hostNetwork": null,
    "successorSlug": "ee",
    "searchTerms": [
      "t-mobile",
      "tmobile",
      "ee legacy"
    ],
    "summary": "T-Mobile UK is no longer an active mobile brand. Check who currently supplies your mobile service.",
    "seoTitle": "T-Mobile UK call forwarding | Connection options",
    "seoDescription": "T-Mobile UK call forwarding: T-Mobile UK is no longer an active mobile brand. Check who currently supplies your mobile service. Find out how to connect your telephone to Telloya.",
    "intro": "T-Mobile UK is no longer an active mobile brand. Check who currently supplies your mobile service.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "T-Mobile UK service",
        "compatibility": "unsupported",
        "notes": "T-Mobile UK is no longer an active mobile brand. Check who currently supplies your mobile service."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Use the voicemail instructions for your current provider.",
    "charges": "Charges depend on your current provider.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Find your current provider",
        "href": "/call-forwarding"
      }
    ],
    "sources": [],
    "relatedSlugs": [
      "ee",
      "orange"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Check your latest bill or SIM account to identify your current provider.",
      "Open the guide for that provider or contact our team."
    ],
    "restoration": "Ask your current provider to confirm and restore your existing telephone settings.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  },
  {
    "slug": "virgin-mobile",
    "name": "Virgin Mobile",
    "category": "mobile",
    "serviceType": "Mobile telephone service",
    "directoryStatus": "legacy",
    "compatibility": "unsupported",
    "hostNetwork": null,
    "successorSlug": null,
    "searchTerms": [
      "virgin mobile",
      "virgin consumer mobile"
    ],
    "summary": "Virgin Mobile's former UK mobile service has closed. Check which provider now supplies your SIM; this is different from Virgin Media landline.",
    "seoTitle": "Virgin Mobile call forwarding | Connection options",
    "seoDescription": "Virgin Mobile call forwarding: Virgin Mobile's former UK mobile service has closed. Check which provider now supplies your SIM; this is different from Virgin Media landline. Find out how to connect your telephone to Telloya.",
    "intro": "Virgin Mobile's former UK mobile service has closed. Check which provider now supplies your SIM; this is different from Virgin Media landline.",
    "recommendedForTelloya": "Our team can help you explore another connection option. Availability depends on your service.",
    "tariffs": [
      {
        "name": "Virgin Mobile service",
        "compatibility": "unsupported",
        "notes": "Virgin Mobile's former UK mobile service has closed. Check which provider now supplies your SIM; this is different from Virgin Media landline."
      }
    ],
    "actions": [
      {
        "kind": "unanswered",
        "title": "Forward missed calls",
        "summary": "Your phone rings first. Unanswered calls can then reach Telloya.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "busy",
        "title": "Forward calls when busy",
        "summary": "Calls can be redirected when your line is busy.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "unreachable",
        "title": "Forward calls when unavailable",
        "summary": "Calls can be redirected when your phone is off or cannot be reached.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      },
      {
        "kind": "all",
        "title": "Forward all calls",
        "summary": "Every incoming call is redirected immediately, without ringing your phone.",
        "activate": null,
        "check": null,
        "cancel": null,
        "confirmationRequired": true,
        "appliesTo": null,
        "notes": ""
      }
    ],
    "voicemail": "Use the voicemail instructions for your current provider.",
    "charges": "Charges depend on your current provider.",
    "troubleshooting": [
      {
        "title": "Need help connecting?",
        "body": "Contact our team if you cannot find the right setting or a test does not work."
      }
    ],
    "support": [
      {
        "label": "Find your current provider",
        "href": "/call-forwarding"
      }
    ],
    "sources": [],
    "relatedSlugs": [
      "virgin-media",
      "ee",
      "o2",
      "vodafone"
    ],
    "lastReviewed": "2026-12-12",
    "setupSteps": [
      "Check your latest bill or SIM account to identify your current provider.",
      "Open the guide for that provider or contact our team."
    ],
    "restoration": "Ask your current provider to confirm and restore your existing telephone settings.",
    "unsupportedGuidance": "Our team can help you explore another connection option. Availability depends on your service."
  }
]\n