import { describe, expect, it } from "vitest"

import { appCheckRuns } from "@/lib/app-check-runs"

describe("appCheckRuns", () => {
  it.each([
    ["a key on a Firebase build", "your-site-key", "firebase", false, true],
    ["no key", undefined, "firebase", false, false],
    ["an empty key", "", "firebase", false, false],
    ["the mock backend, even with a key", "your-site-key", "mock", false, false],
    ["an emulator build, even with a key", "your-site-key", "firebase", true, false],
    ["no backend set (the build default is the mock)", "your-site-key", undefined, false, false],
  ])("%s: %s", (_n, key, backend, emulator, runs) => {
    expect(appCheckRuns(key, backend, emulator)).toBe(runs)
  })
})
