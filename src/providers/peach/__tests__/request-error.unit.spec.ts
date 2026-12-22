import { PeachClient } from "../lib/peach-client"
import { PeachRequestError } from "../lib/request-error"
import { PeachOptions } from "../types"

const logger = { info: () => {}, warn: () => {}, error: () => {} } as any

const OPTS: PeachOptions = {
  mode: "sandbox",
  clientId: "cid",
  clientSecret: "csecret",
  merchantId: "mid",
  entityId: "ent_123",
  secretToken: "sekret",
  referer: "https://store.example.com",
}

// A body Peach might send back that echoes request data: it must never reach `message`.
const ECHO = { "result.code": "200.300.404", echoed: "CARDHOLDER-JANE-4200000000000091" }

type Resp = { ok?: boolean; status?: number; body: any } | "hang"

function mockFetch(responses: Resp[]) {
  const calls: { url: string; init: any }[] = []
  ;(global as any).fetch = jest.fn((url: string, init: any) => {
    calls.push({ url, init })
    const r = responses.shift()
    if (!r) return Promise.reject(new Error(`unexpected fetch to ${url}`))
    if (r === "hang") {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal.reason))
      })
    }
    return Promise.resolve({
      ok: r.ok ?? true,
      status: r.status ?? 200,
      json: async () => r.body,
    } as any)
  })
  return calls
}

const TOKEN_OK = { body: { access_token: "tok_abc", expires_in: 3600 } }

afterEach(() => {
  jest.restoreAllMocks()
  delete (global as any).fetch
})

async function caught(p: Promise<unknown>): Promise<PeachRequestError> {
  try {
    await p
  } catch (e) {
    return e as PeachRequestError
  }
  throw new Error("expected a rejection")
}

describe("PeachRequestError", () => {
  it("a failed /status carries status and result code, and the body only on .body", async () => {
    mockFetch([TOKEN_OK, { ok: false, status: 400, body: ECHO }])
    const err = await caught(new PeachClient(OPTS, logger).getStatus("co_1"))
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.name).toBe("PeachRequestError")
    expect(err.operation).toBe("status")
    expect(err.status).toBe(400)
    expect(err.resultCode).toBe("200.300.404")
    expect(err.timedOut).toBe(false)
    expect(err.message).not.toContain("CARDHOLDER")
    expect(err.message).not.toContain("4200000000000091")
    expect(err.message).not.toContain("co_1")
    expect(err.body).toEqual(ECHO)
  })

  it("a failed OAuth call does not carry the body or the credentials in its message", async () => {
    mockFetch([{ ok: false, status: 403, body: { message: "bad creds for cid/csecret" } }])
    const err = await caught(new PeachClient(OPTS, logger).getToken())
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.operation).toBe("oauth")
    expect(err.status).toBe(403)
    expect(err.resultCode).toBeUndefined()
    expect(err.message).not.toMatch(/csecret|bad creds/)
  })

  it("a failed checkout create and a missing checkoutId are typed and body-free", async () => {
    mockFetch([TOKEN_OK, { ok: false, status: 500, body: ECHO }])
    const client = new PeachClient(OPTS, logger)
    const args = { amount: "1.00", currency: "ZAR", merchantTransactionId: "M1" }
    const failed = await caught(client.createCheckout(args))
    expect(failed.operation).toBe("checkout")
    expect(failed.status).toBe(500)
    expect(failed.message).not.toContain("CARDHOLDER")

    mockFetch([{ body: ECHO }])
    const empty = await caught(client.createCheckout(args))
    expect(empty).toBeInstanceOf(PeachRequestError)
    expect(empty.message).toMatch(/no checkoutId/)
    expect(empty.message).not.toContain("CARDHOLDER")
  })

  it("a refund HTTP failure is typed and body-free", async () => {
    mockFetch([TOKEN_OK, { ok: false, status: 502, body: ECHO }])
    const err = await caught(new PeachClient(OPTS, logger).refund("txn_1", "5.00", "ZAR"))
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.operation).toBe("refund")
    expect(err.status).toBe(502)
    expect(err.message).not.toContain("CARDHOLDER")
  })

  it("a malformed result code in the body is not surfaced", () => {
    const err = new PeachRequestError({ operation: "status", status: 400, body: { "result.code": "000.000.000 junk" } })
    expect(err.resultCode).toBeUndefined()
    expect(err.message).toBe("Peach status request failed (400)")
  })
})

describe("PeachClient timeoutMs", () => {
  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2147483648, "5000"])(
    "refuses timeoutMs %p when the client is made",
    (timeoutMs) => {
      expect(() => new PeachClient({ ...OPTS, timeoutMs: timeoutMs as number }, logger)).toThrow(
        "Peach Payments: timeoutMs must be a whole number of milliseconds from 1 to 2147483647, or unset"
      )
    }
  )

  it.each([1, 5000, 2147483647])("accepts timeoutMs %p", (timeoutMs) => {
    expect(() => new PeachClient({ ...OPTS, timeoutMs }, logger)).not.toThrow()
  })

  it("without timeoutMs no signal is sent (unchanged behaviour)", async () => {
    const calls = mockFetch([TOKEN_OK, { body: { "result.code": "000.100.110" } }])
    await new PeachClient(OPTS, logger).getStatus("co_1")
    expect(calls.every((c) => c.init.signal === undefined)).toBe(true)
  })

  it("with timeoutMs every call carries an AbortSignal", async () => {
    const calls = mockFetch([TOKEN_OK, { body: { "result.code": "000.100.110" } }])
    await new PeachClient({ ...OPTS, timeoutMs: 5000 }, logger).getStatus("co_1")
    expect(calls).toHaveLength(2)
    expect(calls.every((c) => c.init.signal instanceof AbortSignal)).toBe(true)
  })

  it("a hung request rejects with a timed-out PeachRequestError and is not retried", async () => {
    const calls = mockFetch([TOKEN_OK, "hang"])
    const client = new PeachClient({ ...OPTS, timeoutMs: 30 }, logger)
    const err = await caught(client.createCheckout({ amount: "1.00", currency: "ZAR", merchantTransactionId: "M1" }))
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.timedOut).toBe(true)
    expect(err.operation).toBe("checkout")
    expect(err.status).toBeUndefined()
    expect(err.message).toBe("Peach checkout request timed out")
    // one OAuth call and exactly one create: a timeout never creates again
    expect(calls.filter((c) => c.url.endsWith("/v2/checkout"))).toHaveLength(1)
  })

  it("a non-timeout network error propagates unchanged", async () => {
    ;(global as any).fetch = jest.fn(async () => {
      throw new TypeError("fetch failed")
    })
    const err = await caught(new PeachClient({ ...OPTS, timeoutMs: 5000 }, logger).getToken())
    expect(err).toBeInstanceOf(TypeError)
  })
})
