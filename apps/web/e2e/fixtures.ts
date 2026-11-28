// Every spec imports `test` and `expect` from here, never from "@playwright/test" (eslint enforces it): an
// auto fixture fails any test during which the browser reports a Content-Security-Policy violation, in any
// page, popup or frame of its context (#11). Type imports from "@playwright/test" are fine.
import { test as base, expect } from "@playwright/test"

// The browser's own console message, not a page script: an init script is not live in the first about:blank
// document of a popup (the invoice View tab), and a binding call can still be in flight at the end of a test.
// Chrome, Firefox and WebKit all say "Content Security Policy" or "Content-Security-Policy" in it.
export const test = base.extend<{ cspViolations: void }>({
  cspViolations: [
    async ({ context }, use) => {
      const seen: string[] = []
      context.on("console", (m) => {
        if (/Content.Security.Policy/i.test(m.text())) seen.push(m.text())
      })
      await use()
      // One macrotask in each page lets a violation queued by the last action reach the console.
      for (const p of context.pages()) await p.evaluate(() => new Promise((r) => setTimeout(r, 0))).catch(() => {})
      expect(seen, "Content-Security-Policy violations").toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
