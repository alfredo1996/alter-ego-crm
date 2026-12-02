/**
 * ESLint's flat config replaces a rule's options block by block, so the later packages/** block once dropped
 * the zod restriction (#74). This runs the real config over probe files and checks what it reports.
 */
import { join } from "node:path"

import { ESLint } from "eslint"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "../../../../..")
const eslint = new ESLint({ cwd: ROOT })

async function messages(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, filePath) })
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports").map((m) => m.message)
}

const RENT = "packages/modules/rent/src/probe.ts"
const FINANCE = "packages/modules/finance/src/probe.ts"
const ZOD = /it turns off zod's eval-based JIT/

describe("the zod import restriction", () => {
  it.each([
    ["rent", RENT],
    ["finance", FINANCE],
  ])("a value import of zod under packages/ (%s) names the package wrapper", async (_n, file) => {
    const [m, ...rest] = await messages(file, 'import { z } from "zod"\nexport const s = z.string()\n')
    expect(m).toMatch(ZOD)
    expect(m).toContain(`own "lib/zod"`)
    expect(rest).toEqual([])
  })

  it("a zod subpath value import under packages/ is reported too", async () => {
    expect(await messages(RENT, 'import { z } from "zod/v4"\nexport const s = z\n')).toHaveLength(1)
  })

  it.each(['import type { z } from "zod"', 'import { type z } from "zod"'])("a type-only import reports nothing: %s", async (line) => {
    expect(await messages(RENT, `${line}\nexport type T = z.infer<ReturnType<typeof String>>\n`)).toEqual([])
  })

  it("a package still never imports the app", async () => {
    const [m, ...rest] = await messages(RENT, 'import { x } from "@/lib/x"\nexport const y = x\n')
    expect(m).toContain("A workspace package never imports the app.")
    expect(rest).toEqual([])
  })

  it.each(["packages/modules/rent/src/lib/zod.ts", "packages/modules/finance/src/lib/zod.ts"])(
    "the package wrapper %s still never imports the app",
    async (file) => {
      const [m, ...rest] = await messages(file, 'import { x } from "@/lib/x"\nexport const y = x\n')
      expect(m).toContain("A workspace package never imports the app.")
      expect(rest).toEqual([])
    },
  )

  it.each([
    "packages/modules/rent/src/lib/zod.ts",
    "packages/modules/finance/src/lib/zod.ts",
    "apps/web/src/lib/zod.ts",
  ])("the wrapper %s may import zod", async (file) => {
    expect(await messages(file, 'import { z } from "zod"\nz.config({ jitless: true })\nexport { z }\n')).toEqual([])
  })
})
