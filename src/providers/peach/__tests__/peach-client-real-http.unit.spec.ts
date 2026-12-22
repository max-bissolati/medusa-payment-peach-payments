import http from "http"
import { AddressInfo } from "net"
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

// A mocked fetch cannot show what a timeout does to the response body: only the real one
// reads the body from a stream the AbortSignal can cut off. So these tests run the client's
// real fetch against a real local server standing in for Peach.
const realFetch = globalThis.fetch

const TIMEOUT_MS = 1000
// Well past the timeout, so the abort always lands while the body is still being read.
const LATE_BODY_MS = 3000
const TOKEN_OK = JSON.stringify({ access_token: "tok_abc", expires_in: 3600 })
const STATUS_OK = JSON.stringify({ "result.code": "000.100.110", id: "tx_late", amount: "1.00" })

type Reply = { status?: number; body: string; bodyDelayMs?: number }

let server: http.Server | undefined
let base = ""
let requests: string[] = []
let headersAfterMs: Record<string, number> = {}

/** A local server: every path gets what `reply` returns (OAuth a token by default). Headers go out at once. */
async function startPeach(reply: (path: string) => Reply, oauth?: Reply): Promise<void> {
  requests = []
  headersAfterMs = {}
  server = http.createServer((req, res) => {
    const path = req.url || ""
    requests.push(path)
    req.resume()
    const route = path === "/api/oauth/token" ? oauth ?? { body: TOKEN_OK } : reply(path)
    res.writeHead(route.status ?? 200, { "Content-Type": "application/json" })
    if (!route.bodyDelayMs) {
      res.end(route.body)
      return
    }
    // Node buffers headers until the first write: send them now, so only the body is late.
    res.flushHeaders()
    const timer = setTimeout(() => res.end(route.body), route.bodyDelayMs)
    res.on("close", () => clearTimeout(timer))
  })
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve))
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}

async function stopPeach(): Promise<void> {
  if (!server) return
  server.closeAllConnections()
  await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
}

/** The client's own fetch, with only the host swapped for the local server: same request, same signal. */
function aimClientAtServer() {
  ;(global as any).fetch = (input: unknown, init?: RequestInit) => {
    const url = new URL(String(input))
    const startedAt = Date.now()
    return realFetch(`${base}${url.pathname}${url.search}`, init).then((res) => {
      headersAfterMs[url.pathname] = Date.now() - startedAt
      return res
    })
  }
}

const lateBody = (body: string, status = 200): Reply => ({ status, body, bodyDelayMs: LATE_BODY_MS })

/** Fails unless the headers of `path` arrived inside the timeout, i.e. the timeout cut off the body read. */
function expectHeadersArrivedInTime(path: string): void {
  expect(headersAfterMs[path]).toBeGreaterThanOrEqual(0)
  expect(headersAfterMs[path]).toBeLessThan(TIMEOUT_MS)
}

async function caught(p: Promise<unknown>): Promise<PeachRequestError> {
  try {
    await p
  } catch (e) {
    return e as PeachRequestError
  }
  throw new Error("expected a rejection")
}

afterEach(async () => {
  ;(global as any).fetch = realFetch
  await stopPeach()
})

describe("PeachClient timeoutMs: the timeout covers the response body", () => {
  it("a /status whose body arrives after the timeout throws a timed-out status error instead of resolving", async () => {
    await startPeach(() => lateBody(STATUS_OK))
    aimClientAtServer()
    const err = await caught(new PeachClient({ ...OPTS, timeoutMs: TIMEOUT_MS }, logger).getStatus("co_1"))
    expectHeadersArrivedInTime("/v2/checkout/co_1/status")
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.timedOut).toBe(true)
    expect(err.operation).toBe("status")
    expect(err.status).toBeUndefined()
    expect(err.message).toBe("Peach status request timed out")
  })

  it("a non-2xx /status whose body arrives after the timeout is a timeout, not an HTTP failure", async () => {
    await startPeach(() => lateBody('{"result.code":"200.300.404"}', 500))
    aimClientAtServer()
    const err = await caught(new PeachClient({ ...OPTS, timeoutMs: TIMEOUT_MS }, logger).getStatus("co_1"))
    expectHeadersArrivedInTime("/v2/checkout/co_1/status")
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.timedOut).toBe(true)
    expect(err.operation).toBe("status")
    expect(err.status).toBeUndefined()
    expect(err.resultCode).toBeUndefined()
    expect(err.message).toBe("Peach status request timed out")
  })

  it("a checkout create whose body arrives after the timeout throws a timed-out checkout error, and is not retried", async () => {
    await startPeach(() => lateBody('{"checkoutId":"co_late"}'))
    aimClientAtServer()
    const client = new PeachClient({ ...OPTS, timeoutMs: TIMEOUT_MS }, logger)
    const err = await caught(
      client.createCheckout({ amount: "1.00", currency: "ZAR", merchantTransactionId: "M1" })
    )
    expectHeadersArrivedInTime("/v2/checkout")
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.timedOut).toBe(true)
    expect(err.operation).toBe("checkout")
    expect(err.status).toBeUndefined()
    expect(err.message).toBe("Peach checkout request timed out")
    expect(requests.filter((path) => path === "/v2/checkout")).toHaveLength(1)
  })

  it("an OAuth call whose body arrives after the timeout throws a timed-out oauth error", async () => {
    await startPeach(() => lateBody(STATUS_OK), lateBody(TOKEN_OK))
    aimClientAtServer()
    const err = await caught(new PeachClient({ ...OPTS, timeoutMs: TIMEOUT_MS }, logger).getToken())
    expectHeadersArrivedInTime("/api/oauth/token")
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.timedOut).toBe(true)
    expect(err.operation).toBe("oauth")
    expect(err.status).toBeUndefined()
    expect(err.message).toBe("Peach oauth request timed out")
  })

  it("a refund whose body arrives after the timeout throws a timed-out refund error, not a declined refund", async () => {
    await startPeach(() => lateBody('{"result.code":"000.000.000"}'))
    aimClientAtServer()
    const err = await caught(
      new PeachClient({ ...OPTS, timeoutMs: TIMEOUT_MS }, logger).refund("txn_1", "5.00", "ZAR")
    )
    expectHeadersArrivedInTime("/v1/checkout/refund")
    expect(err).toBeInstanceOf(PeachRequestError)
    expect(err.timedOut).toBe(true)
    expect(err.operation).toBe("refund")
    expect(err.status).toBeUndefined()
    expect(err.message).toBe("Peach refund request timed out")
  })
})

describe("PeachClient: what stays the same", () => {
  it("without timeoutMs a late body is read in full (no timeout, as before)", async () => {
    await startPeach(() => ({ body: STATUS_OK, bodyDelayMs: 75 }))
    aimClientAtServer()
    const s = await new PeachClient(OPTS, logger).getStatus("co_1")
    expect(s.resultCode).toBe("000.100.110")
    expect(s.transactionId).toBe("tx_late")
    expect(s.amount).toBe("1.00")
  })

  it("a body that is not valid JSON still reads as an empty object when no timeout fired", async () => {
    await startPeach(() => ({ body: '{"result.code":"000.100.110",', bodyDelayMs: 75 }))
    aimClientAtServer()
    const warn = jest.fn()
    const s = await new PeachClient({ ...OPTS, timeoutMs: TIMEOUT_MS }, { ...logger, warn } as any).getStatus(
      "co_1"
    )
    expect(s.resultCode).toBeUndefined()
    expect(s.raw).toEqual({})
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
