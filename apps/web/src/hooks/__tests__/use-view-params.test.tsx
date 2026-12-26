import { lastAddress, useViewParams } from "@alter-ego/ui/use-view-params"
import { act, renderHook } from "@testing-library/react"
import { expect, it } from "vitest"


import { goTo } from "@/test-utils/next-address"

it("adds a second write to the first, when it comes before the page has read the first one back", () => {
  goTo("/cash-book?present=1&solution=s1")
  const { result } = renderHook(() => useViewParams())
  const [, go] = result.current
  // The same `go` twice, as a tab that takes focus and activates itself does before the router has moved.
  act(() => {
    go({ month: "2026-09" })
    go({ tab: "owed" })
  })
  expect(window.location.search).toBe("?present=1&solution=s1&month=2026-09&tab=owed")
  // Present and an old link's ?solution= are not the view: a link back must not bring either back.
  expect(lastAddress("/cash-book")).toBe("/cash-book?month=2026-09&tab=owed")
  expect(lastAddress("/tasks")).toBe("/tasks")
})
