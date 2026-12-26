import { lastAddress, useViewParams } from "@alter-ego/ui/use-view-params"
import { act, render, renderHook, screen } from "@testing-library/react"
import { expect, it } from "vitest"

import { goTo } from "@/test-utils/next-address"
import { withoutWaiting } from "@/test-utils/without-waiting"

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

it("moves the page in the same tick as its address, so nothing is typed into the view it left", async () => {
  goTo("/hours?week=2026-09-14")
  function Page() {
    const [params, go] = useViewParams()
    return <button onClick={() => go({ week: "2026-09-21" })}>{params.get("week")}</button>
  }
  render(<Page />)
  const button = screen.getByRole("button")
  await withoutWaiting(() => button.click())
  expect(window.location.search).toBe("?week=2026-09-21")
  expect(button).toHaveTextContent("2026-09-21")
  // And stays there once the router has caught up; Back then leaves it.
  await act(async () => {})
  expect(button).toHaveTextContent("2026-09-21")
  await act(async () => goTo("/hours"))
  expect(button).toHaveTextContent("")
})
