// Every spec imports `test` and `expect` from here, never from "@playwright/test" (eslint enforces it): an
// auto fixture fails any test during which the browser reports a Content-Security-Policy violation, in any
// page, popup or frame of its context (#11). Type imports from "@playwright/test" are fine.
/* eslint-disable no-restricted-imports -- the one place that wraps Playwright's own test */
import { test as base, expect } from "@playwright/test"

export const test = base.extend<{ cspViolations: void }>({
  cspViolations: [
    async ({ context }, use) => {
      const seen: string[] = []
      await context.exposeFunction("__reportCspViolation", (v: string) => seen.push(v))
      await context.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          const report = (window as unknown as { __reportCspViolation?: (v: string) => void }).__reportCspViolation
          report?.(`${e.violatedDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile || e.documentURI}:${e.lineNumber})`)
        })
      })
      await use()
      expect(seen, "Content-Security-Policy violations").toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
