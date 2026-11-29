import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const initializeApp = vi.fn(() => ({ name: "[DEFAULT]" }))
const initializeAppCheck = vi.fn()
const ReCaptchaEnterpriseProvider = vi.fn(function (this: { key: string }, key: string) {
  this.key = key
})

vi.mock("firebase/app", () => ({ initializeApp, getApps: () => [] }))
vi.mock("firebase/app-check", () => ({ initializeAppCheck, ReCaptchaEnterpriseProvider }))
vi.mock("firebase/auth", () => ({ getAuth: vi.fn(), connectAuthEmulator: vi.fn() }))
vi.mock("firebase/firestore", () => ({ getFirestore: vi.fn(), connectFirestoreEmulator: vi.fn() }))
vi.mock("firebase/storage", () => ({ getStorage: vi.fn(), connectStorageEmulator: vi.fn() }))

type Debug = { FIREBASE_APPCHECK_DEBUG_TOKEN?: unknown }

async function load(env: Record<string, unknown>, hostname: string | null) {
  vi.resetModules()
  vi.doMock("@/lib/env", () => ({
    env: {
      NEXT_PUBLIC_FIREBASE_API_KEY: "k",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "d.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "p",
      NEXT_PUBLIC_BACKEND: "firebase",
      ...env,
    },
  }))
  // null: the server, where there is no window.
  vi.stubGlobal("window", hostname === null ? undefined : { location: { hostname } })
  const mod = await import("@/lib/firebase-client")
  mod.getFirebaseDb()
}

beforeEach(() => {
  vi.clearAllMocks()
  delete (globalThis as Debug).FIREBASE_APPCHECK_DEBUG_TOKEN
})
afterEach(() => vi.unstubAllGlobals())

describe("App Check in the Firebase client", () => {
  it("starts with the site key, auto-refreshing, right after the app", async () => {
    await load({ NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key" }, "app.example.com")
    expect(ReCaptchaEnterpriseProvider).toHaveBeenCalledExactlyOnceWith("your-site-key")
    expect(initializeAppCheck).toHaveBeenCalledExactlyOnceWith(
      { name: "[DEFAULT]" },
      { provider: expect.objectContaining({ key: "your-site-key" }), isTokenAutoRefreshEnabled: true },
    )
  })

  it.each([
    ["no site key", { NEXT_PUBLIC_BACKEND: "firebase" }],
    ["the mock backend, even with a key", { NEXT_PUBLIC_BACKEND: "mock", NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key" }],
    ["an emulator build, even with a key", { NEXT_PUBLIC_USE_EMULATOR: true, NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key" }],
  ])("stays off with %s", async (_n, env) => {
    await load(env, "app.example.com")
    expect(initializeAppCheck).not.toHaveBeenCalled()
  })

  it("stays off on the server, where there is no window", async () => {
    await load({ NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key" }, null)
    expect(initializeAppCheck).not.toHaveBeenCalled()
  })

  it.each([
    ["localhost", true],
    ["127.0.0.1", true],
    ["[::1]", true],
    ["app.example.com", false],
    ["localhost.example.com", false],
  ])("debug token on %s: %s", async (hostname, debug) => {
    await load({ NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key" }, hostname)
    expect((globalThis as Debug).FIREBASE_APPCHECK_DEBUG_TOKEN).toBe(debug ? true : undefined)
  })

  it("sets the debug token before App Check starts", async () => {
    let seen: unknown
    initializeAppCheck.mockImplementationOnce(() => {
      seen = (globalThis as Debug).FIREBASE_APPCHECK_DEBUG_TOKEN
    })
    await load({ NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key" }, "localhost")
    expect(seen).toBe(true)
  })
})
