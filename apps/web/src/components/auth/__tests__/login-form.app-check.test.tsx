import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const env = vi.hoisted(() => ({
  NEXT_PUBLIC_BACKEND: "firebase",
  NEXT_PUBLIC_USE_EMULATOR: false,
  NEXT_PUBLIC_RECAPTCHA_SITE_KEY: undefined as string | undefined,
}))
vi.mock("@/lib/env", () => ({ env }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ signIn: vi.fn() }) }))

import { LoginForm } from "../login-form"

const LINE = "This site is protected by reCAPTCHA."

beforeEach(() => {
  env.NEXT_PUBLIC_BACKEND = "firebase"
  env.NEXT_PUBLIC_USE_EMULATOR = false
  env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY = undefined
})

// The SDK hides reCAPTCHA's badge, so Google asks for this line in the sign-in flow. The wording is the one
// in https://docs.cloud.google.com/recaptcha/docs/faq ("hide the badge"); it has no links since 2 April 2026.
describe("the reCAPTCHA line on sign-in", () => {
  it("shows when App Check runs", () => {
    env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY = "your-site-key"
    render(<LoginForm />)
    expect(screen.getByText(LINE)).toBeInTheDocument()
  })

  it.each([
    ["no site key", {}],
    ["the mock backend", { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key", NEXT_PUBLIC_BACKEND: "mock" }],
    ["an emulator build", { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "your-site-key", NEXT_PUBLIC_USE_EMULATOR: true }],
  ])("is absent with %s, where App Check never starts", (_n, set) => {
    Object.assign(env, set)
    render(<LoginForm />)
    expect(screen.queryByText(LINE)).toBeNull()
  })
})
