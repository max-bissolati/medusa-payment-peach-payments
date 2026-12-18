/**
 * A failed call to Peach. The message carries only the operation, the HTTP status and
 * Peach's result code, never Peach's response body: a body can echo request fields, so
 * it is kept on `body` for a caller that chooses to inspect it, and is not logged by
 * anything that logs `message`.
 */
export class PeachRequestError extends Error {
  /** What was being done, e.g. "oauth", "checkout", "status", "refund". */
  readonly operation: string
  /** Peach's HTTP status, absent when no response arrived (a timeout). */
  readonly status?: number
  /** Peach's `result.code` from the response body, when it carried a well-formed one. */
  readonly resultCode?: string
  /** True when the request was aborted by the client's `timeoutMs`. */
  readonly timedOut: boolean
  /** Peach's parsed response body. May hold request data: do not log it. */
  readonly body?: unknown

  constructor(args: {
    operation: string
    status?: number
    body?: unknown
    timedOut?: boolean
    cause?: unknown
  }) {
    const resultCode = resultCodeOf(args.body)
    const parts = [
      args.timedOut ? "timed out" : `failed (${args.status ?? "no response"})`,
      resultCode ? `result.code=${resultCode}` : "",
    ].filter(Boolean)
    super(`Peach ${args.operation} request ${parts.join(" ")}`)
    this.name = "PeachRequestError"
    this.operation = args.operation
    this.status = args.status
    this.resultCode = resultCode
    this.timedOut = args.timedOut === true
    this.body = args.body
    if (args.cause !== undefined) {
      ;(this as { cause?: unknown }).cause = args.cause
    }
  }
}

/** Only a well-formed `ddd.ddd.ddd` code is surfaced, so the message stays free of body text. */
function resultCodeOf(body: unknown): string | undefined {
  if (!body || typeof body !== "object") {
    return undefined
  }
  const b = body as Record<string, any>
  const code = b["result.code"] ?? b.result?.code
  return typeof code === "string" && /^\d{3}\.\d{3}\.\d{3}$/.test(code) ? code : undefined
}

/** True for the error `fetch` throws when an `AbortSignal.timeout` fires. */
export function isTimeoutAbort(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name
  return name === "TimeoutError" || name === "AbortError"
}
