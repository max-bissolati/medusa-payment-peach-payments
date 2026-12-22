import * as lib from "../../../lib"
import { PeachClient, PEACH_HOSTS } from "../lib/peach-client"
import { PeachRequestError } from "../lib/request-error"
import { verifyPeachWebhook } from "../lib/verify-webhook"
import { mapResultCodeToStatus, isSuccessful } from "../lib/result-codes"
import { amountsMatch } from "../lib/amount"

// The library entry point (`medusa-payment-peach-payments/lib`) re-exports the very same
// values the provider uses: no copies, no wrappers, no behaviour of its own.
describe("library entry point (src/lib.ts)", () => {
  it("re-exports the client, hosts, verifier, result codes, amount check and error", () => {
    expect(lib.PeachClient).toBe(PeachClient)
    expect(lib.PEACH_HOSTS).toBe(PEACH_HOSTS)
    expect(lib.PeachRequestError).toBe(PeachRequestError)
    expect(lib.verifyPeachWebhook).toBe(verifyPeachWebhook)
    expect(lib.mapResultCodeToStatus).toBe(mapResultCodeToStatus)
    expect(lib.isSuccessful).toBe(isSuccessful)
    expect(lib.amountsMatch).toBe(amountsMatch)
  })

  it("exports nothing else at runtime", () => {
    expect(Object.keys(lib).sort()).toEqual(
      [
        "PEACH_HOSTS",
        "PeachClient",
        "PeachRequestError",
        "amountsMatch",
        "isSuccessful",
        "mapResultCodeToStatus",
        "verifyPeachWebhook",
      ].sort()
    )
  })

  it("serves the sandbox and production hosts unchanged", () => {
    expect(lib.PEACH_HOSTS.sandbox.checkout).toBe("https://testsecure.peachpayments.com")
    expect(lib.PEACH_HOSTS.production.checkout).toBe("https://secure.peachpayments.com")
  })
})
