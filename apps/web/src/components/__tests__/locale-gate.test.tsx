import { renderToString } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import RegisterPage from "@/app/(auth)/register/page"
import RootNotFound from "@/app/not-found"
import { LocaleProvider } from "@/components/locale-provider"

const path = vi.hoisted(() => ({ value: "/register" }))
vi.mock("next/navigation", () => ({ usePathname: () => path.value }))

// The server's HTML is what an Italian user sees before the page hydrates: it must not be English.
const serverHtml = (node: React.ReactNode) => renderToString(<LocaleProvider>{node}</LocaleProvider>)

describe("the first paint, before the language is resolved", () => {
  it.each([
    ["/register", <RegisterPage key="r" />],
    ["/missing", <RootNotFound key="n" />],
    ["/login", <p key="l">Sign In</p>],
  ])("%s paints nothing", (p, page) => {
    path.value = p
    expect(serverHtml(page)).toBe("")
  })

  it("the docs paint at once, in their own language", () => {
    path.value = "/it/docs/start"
    expect(serverHtml(<p>Guida</p>)).toContain("Guida")
  })
})
