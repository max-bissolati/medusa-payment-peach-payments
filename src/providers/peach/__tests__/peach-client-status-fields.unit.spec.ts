import { PeachClient } from "../lib/peach-client"
import { PeachOptions } from "../types"

const logger = { info: () => {}, warn: () => {}, error: () => {} } as any

const OPTS: PeachOptions = {
  mode: "sandbox",
  clientId: "cid",
  clientSecret: "csecret",
  merchantId: "mid",
  entityId: "ent_123",
  referer: "https://store.example.com",
}

function mockStatus(body: Record<string, unknown>) {
  const responses = [{ access_token: "tok_abc", expires_in: 3600 }, body]
  ;(global as any).fetch = jest.fn(async (url: string) => {
    const next = responses.shift()
    if (!next) throw new Error(`unexpected fetch to ${url}`)
    return { ok: true, status: 200, json: async () => next } as any
  })
}

afterEach(() => {
  jest.restoreAllMocks()
  delete (global as any).fetch
})

describe("PeachClient.getStatus: currency and merchantTransactionId", () => {
  it("reads both from the flat /status shape", async () => {
    mockStatus({
      "result.code": "000.100.110",
      id: "tx_1",
      amount: "10.00",
      currency: "ZAR",
      merchantTransactionId: "ABCDEF0123456789",
    })
    const s = await new PeachClient(OPTS, logger).getStatus("co_1")
    expect(s.currency).toBe("ZAR")
    expect(s.merchantTransactionId).toBe("ABCDEF0123456789")
  })

  it("reads both from a nested payment object", async () => {
    mockStatus({
      payment: {
        result: { code: "000.100.110" },
        id: "tx_2",
        currency: "USD",
        merchantTransactionId: "M2",
      },
    })
    const s = await new PeachClient(OPTS, logger).getStatus("co_2")
    expect(s.currency).toBe("USD")
    expect(s.merchantTransactionId).toBe("M2")
  })

  it("reads both from the first entry of payments[]", async () => {
    mockStatus({
      payments: [{ result: { code: "000.100.110" }, currency: "ZAR", merchantTransactionId: "M3" }],
    })
    const s = await new PeachClient(OPTS, logger).getStatus("co_3")
    expect(s.currency).toBe("ZAR")
    expect(s.merchantTransactionId).toBe("M3")
  })

  it("leaves both absent when Peach omits them", async () => {
    mockStatus({ "result.code": "000.100.110", id: "tx_4" })
    const s = await new PeachClient(OPTS, logger).getStatus("co_4")
    expect("currency" in s).toBe(false)
    expect("merchantTransactionId" in s).toBe(false)
  })

  it("leaves blank or non-string values absent rather than guessing", async () => {
    mockStatus({ "result.code": "000.100.110", currency: "  ", merchantTransactionId: 12345 })
    const s = await new PeachClient(OPTS, logger).getStatus("co_5")
    expect(s.currency).toBeUndefined()
    expect(s.merchantTransactionId).toBeUndefined()
  })
})
