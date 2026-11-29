import { ReCaptchaEnterpriseProvider } from "firebase/app-check"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GuardedReCaptchaProvider, RECAPTCHA_TIMEOUT_MS } from "@/lib/guarded-recaptcha-provider"

// The real SDK, not a mock: the guard overrides a method the SDK marks @internal and leaves out of its typings.
type Inner = { getToken: () => Promise<{ token: string; expireTimeMillis: number }> }
const inner = ReCaptchaEnterpriseProvider.prototype as unknown as Inner

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("GuardedReCaptchaProvider", () => {
  it("is still the SDK's provider, with the method the SDK calls for a token", () => {
    expect(new GuardedReCaptchaProvider("k")).toBeInstanceOf(ReCaptchaEnterpriseProvider)
    expect(typeof inner.getToken).toBe("function")
  })

  it("gives the SDK's token when reCAPTCHA answers in time", async () => {
    vi.spyOn(inner, "getToken").mockResolvedValue({ token: "t", expireTimeMillis: 1 })
    await expect(new GuardedReCaptchaProvider("k").getToken()).resolves.toEqual({ token: "t", expireTimeMillis: 1 })
  })

  it("gives up after the timeout when reCAPTCHA never answers, and then fails at once", async () => {
    const sdk = vi.spyOn(inner, "getToken").mockReturnValue(new Promise(() => {}))
    const p = new GuardedReCaptchaProvider("k")
    const first = p.getToken()
    const settled = expect(first).rejects.toThrow("reCAPTCHA did not answer")
    await vi.advanceTimersByTimeAsync(RECAPTCHA_TIMEOUT_MS)
    await settled
    // A second request does not wait the timeout again, nor ask the SDK again while the first is pending.
    await expect(p.getToken()).rejects.toThrow("reCAPTCHA did not answer")
    expect(sdk).toHaveBeenCalledTimes(1)
  })

  it("asks the SDK again once the late answer has arrived", async () => {
    let answer!: (t: { token: string; expireTimeMillis: number }) => void
    vi.spyOn(inner, "getToken")
      .mockReturnValueOnce(new Promise((r) => (answer = r)))
      .mockResolvedValueOnce({ token: "fresh", expireTimeMillis: 3 })
    const p = new GuardedReCaptchaProvider("k")
    const settled = expect(p.getToken()).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(RECAPTCHA_TIMEOUT_MS)
    await settled
    answer({ token: "late", expireTimeMillis: 2 })
    await vi.advanceTimersByTimeAsync(0)
    await expect(p.getToken()).resolves.toEqual({ token: "fresh", expireTimeMillis: 3 })
  })
})
