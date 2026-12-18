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
  shopperResultUrl: "https://store.example.com/return",
}

function mockCreate() {
  const calls: { url: string; init: any }[] = []
  const responses = [
    { access_token: "tok_abc", expires_in: 3600 },
    { checkoutId: "co_1", redirectUrl: "https://testsecure.peachpayments.com/checkout/co_1" },
  ]
  ;(global as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, init })
    const next = responses.shift()
    if (!next) throw new Error(`unexpected fetch to ${url}`)
    return { ok: true, status: 200, json: async () => next } as any
  })
  return () => JSON.parse(calls[1].init.body)
}

const BASE = { amount: "10.00", currency: "ZAR", merchantTransactionId: "M1" }

afterEach(() => {
  jest.restoreAllMocks()
  delete (global as any).fetch
})

describe("createCheckout customParameters", () => {
  it("sends the caller's custom parameters", async () => {
    const body = mockCreate()
    await new PeachClient(OPTS, logger).createCheckout({
      ...BASE,
      customParameters: { playlocalAttempt: "bpla_01ABC" },
    })
    expect(body().customParameters).toEqual({ playlocalAttempt: "bpla_01ABC" })
  })

  it("merges them with medusaSessionId, which wins on a clash", async () => {
    const body = mockCreate()
    await new PeachClient(OPTS, logger).createCheckout({
      ...BASE,
      sessionId: "payses_1",
      customParameters: { medusaSessionId: "spoofed", orderRef: "o1" },
    })
    expect(body().customParameters).toEqual({ medusaSessionId: "payses_1", orderRef: "o1" })
  })

  it("sends no customParameters key when there are none (unchanged behaviour)", async () => {
    const body = mockCreate()
    await new PeachClient(OPTS, logger).createCheckout({ ...BASE, customParameters: {} })
    expect("customParameters" in body()).toBe(false)
  })

  it("does not mutate the caller's object", async () => {
    mockCreate()
    const params = { playlocalAttempt: "a1" }
    await new PeachClient(OPTS, logger).createCheckout({ ...BASE, sessionId: "s1", customParameters: params })
    expect(params).toEqual({ playlocalAttempt: "a1" })
  })
})
