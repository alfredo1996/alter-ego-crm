import { describe, expect, it } from "vitest"

import { recordDialog } from "../record-dialog"

const NONE = { expenses: [], loans: [], movements: [] }

describe("recordDialog", () => {
  it.each(["expense", "loan", "movement"] as const)("opens nothing for a %s that is gone", (source) => {
    expect(recordDialog(source, "gone", NONE)).toBeNull()
  })
})
