import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "../../../../..")
const SCANNED = ["apps/web/src", "packages/ui/src", "packages/modules/rent/src"]
const FORMAT = /new Intl\.NumberFormat\(|Intl\.DateTimeFormat\(|Intl\.ListFormat\(|\.toLocale(?:Date|Time)?String\(/

/** A file that may format by hand, with the reason. Everything else goes through `@alter-ego/kernel`. */
const ALLOWED: Record<string, string> = {
  "apps/web/src/lib/mcp/": "the MCP layer is English by design (lib/mcp/tools/english.ts)",
  "apps/web/src/lib/prima-nota-workbook": "the prima nota workbook is Italian by design",
  "packages/ui/src/ui/calendar.tsx": "the month dropdown takes the app language's INTL_LOCALE; `data-day` is never displayed",
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return e.name === "__tests__" || e.name === "node_modules" ? [] : sources(path)
    return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : []
  })
}

describe("money and dates follow the app's language", () => {
  it("no source formats a number or a date by hand outside the kernel", () => {
    const offenders = SCANNED.flatMap((d) => sources(join(ROOT, d)))
      .map((f) => relative(ROOT, f))
      .filter((f) => !Object.keys(ALLOWED).some((prefix) => f.startsWith(prefix)))
      .filter((f) => FORMAT.test(readFileSync(join(ROOT, f), "utf8")))
    expect(offenders).toEqual([])
  })
})
