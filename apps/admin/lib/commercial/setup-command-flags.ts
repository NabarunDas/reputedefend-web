import { commercialBeginSetupEnabled } from "./begin-setup-flag"
import { commercialConfirmAiConfigurationEnabled } from "./confirm-ai-configuration-flag"
import { commercialConfirmPreferencesEnabled } from "./confirm-preferences-flag"
import { commercialInitiateAgentTestCallEnabled } from "./initiate-agent-test-call-flag"
import { commercialProviderLane, type CommercialProviderLane } from "./provider-lane"
import { commercialRecordForwardingInstructionsEnabled } from "./record-forwarding-instructions-flag"
import { commercialRecordNumberAllocationEnabled } from "./record-number-allocation-flag"
import { commercialReleaseTestNumberEnabled } from "./release-test-number-flag"
import { commercialSetupQueueEnabled } from "./setup-queue-flag"
import { commercialVerifyAgentTestCallEnabled } from "./verify-agent-test-call-flag"

export type SetupCommandFlags = {
  beginSetupEnabled: boolean
  confirmPreferencesEnabled: boolean
  confirmAiConfigurationEnabled: boolean
  recordNumberAllocationEnabled: boolean
  releaseTestNumberEnabled: boolean
  recordForwardingInstructionsEnabled: boolean
  initiateAgentTestCallEnabled: boolean
  verifyAgentTestCallEnabled: boolean
  providerLane: CommercialProviderLane | null
}

/** The same gates the paid setup queue already uses. */
export function setupCommandFlags(): SetupCommandFlags {
  const queue = commercialSetupQueueEnabled()
  return {
    beginSetupEnabled: queue && commercialBeginSetupEnabled(),
    confirmPreferencesEnabled: queue && commercialConfirmPreferencesEnabled(),
    confirmAiConfigurationEnabled: queue && commercialConfirmAiConfigurationEnabled(),
    recordNumberAllocationEnabled: queue && commercialRecordNumberAllocationEnabled(),
    releaseTestNumberEnabled: queue && commercialReleaseTestNumberEnabled(),
    recordForwardingInstructionsEnabled: queue && commercialRecordForwardingInstructionsEnabled(),
    initiateAgentTestCallEnabled: queue && commercialInitiateAgentTestCallEnabled(),
    verifyAgentTestCallEnabled: queue && commercialVerifyAgentTestCallEnabled(),
    providerLane: commercialProviderLane(),
  }
}
