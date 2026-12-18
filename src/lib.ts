/**
 * The plugin's Peach library, for a consumer that calls Peach directly instead of through
 * Medusa's Payment module: `import { PeachClient } from "medusa-payment-peach-payments/lib"`.
 *
 * Re-exports only; nothing here changes the provider's behaviour.
 */
export { PeachClient, PEACH_HOSTS } from "./providers/peach/lib/peach-client"
export type { CreateCheckoutArgs } from "./providers/peach/lib/peach-client"
export { PeachRequestError } from "./providers/peach/lib/request-error"
export { verifyPeachWebhook } from "./providers/peach/lib/verify-webhook"
export type { VerifyResult, WebhookHeaders } from "./providers/peach/lib/verify-webhook"
export { mapResultCodeToStatus, isSuccessful } from "./providers/peach/lib/result-codes"
export { amountsMatch } from "./providers/peach/lib/amount"
export type {
  PeachMode,
  PeachOptions,
  PeachResultCodeOverrides,
  PeachCheckoutResult,
  PeachStatusResult,
  PeachStatusShipping,
  PeachStatusCustomer,
} from "./providers/peach/types"
