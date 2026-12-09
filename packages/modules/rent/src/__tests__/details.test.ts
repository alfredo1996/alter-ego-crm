import { createTranslator } from "next-intl"
import { describe, expect, it } from "vitest"

import { leaseNotSet, tenantNotSet } from "../details"
import { compareRooms } from "../lease"
import english from "../messages/en.json"
import italian from "../messages/it.json"
import { RENT_TRANSLATOR, wordsOf, type RentT } from "../words"

const wordsIn = (locale: "en" | "it") => wordsOf(createTranslator({ locale, messages: locale === "en" ? english : italian, ...RENT_TRANSLATOR }) as unknown as RentT)
const { notSetLine, notSetWords, roomsText } = wordsIn("en")

const full = { taxId: "X1", street: "Via Test 1", postcode: "10100", city: "Turin", country: "Italy" }

describe("tenantNotSet", () => {
  it.each([
    ["nothing missing", full, []],
    ["no tax ID", { ...full, taxId: null }, ["tax ID"]],
    ["any one address part missing", { ...full, postcode: null }, ["residence"]],
    ["both", { taxId: null, street: null, postcode: null, city: null, country: null }, ["tax ID", "residence"]],
  ])("%s", (_name, t, expected) => {
    expect(tenantNotSet(t)).toEqual(expected)
  })
})

describe("leaseNotSet and its words", () => {
  it("puts the room first, then the tenant's details", () => {
    expect(leaseNotSet({ room: null }, { ...full, taxId: null, city: null })).toEqual(["room", "tax ID", "residence"])
    expect(leaseNotSet({ room: "Room 2" }, full)).toEqual([])
  })

  it("prints the amber line and the Edit Tenant words", () => {
    expect(notSetLine(["room", "tax ID"])).toBe("Not set: room, tax ID")
    expect(notSetLine([])).toBeNull()
    expect(notSetWords(["tax ID", "residence"])).toBe("Tax ID and residence not set")
    expect(notSetWords(["tax ID"])).toBe("Tax ID not set")
    expect(notSetWords([])).toBeNull()
  })

  it("starts the Italian shortfall pill with a capital, like Pagato and Non pagato", () => {
    const cell = { status: "partial", due: 450, paid: 300 } as Parameters<ReturnType<typeof wordsIn>["statusWord"]>[0]
    expect(wordsIn("it").statusWord(cell)).toBe("Mancano €150")
  })

  it("prints them in Italian: the amber line, the Edit Tenant words, the rooms count", () => {
    const it_ = wordsIn("it")
    expect(it_.notSetLine(["room", "tax ID"])).toBe("Da indicare: camera, codice fiscale")
    expect(it_.notSetWords(["tax ID"])).toBe("manca codice fiscale")
    expect(it_.notSetWords(["tax ID", "residence"])).toBe("mancano codice fiscale e residenza")
    expect(it_.notSetWords(["room", "tax ID", "residence"])).toBe("mancano camera, codice fiscale e residenza")
    expect([1, 2].map((n) => it_.roomsText(Array.from({ length: n }, (_, i) => ({ tenantId: `t${i}`, room: `Room ${i}` }))))).toEqual(["1 camera", "2 camere"])
    expect(it_.roomsText([{ tenantId: "a", room: "Room 1" }, { tenantId: "b", room: null }])).toBe("1 camera, 1 non indicata")
    expect(it_.roomsText([{ tenantId: "a", room: null }])).toBe("camera non indicata")
  })
})

describe("roomsText", () => {
  const l = (tenantId: string, room: string | null) => ({ tenantId, room })
  it.each([
    ["every room set", [l("a", "Room 1"), l("b", "Room 2")], "2 rooms"],
    ["one room, renewed", [l("a", "Room 1"), l("a", "Room 1")], "1 room"],
    ["some not set", [l("a", "Room 1"), l("b", "Room 2"), l("c", null)], "2 rooms, 1 not set"],
    ["all not set", [l("a", null), l("b", null)], "rooms not set"],
    ["one lease, not set", [l("a", null)], "room not set"],
    ["a renewal with no room is one tenant", [l("a", "Room 1"), l("b", null), l("b", null)], "1 room, 1 not set"],
  ])("%s", (_name, leases, expected) => {
    expect(roomsText(leases)).toBe(expected)
  })
})

describe("compareRooms", () => {
  it("sorts naturally and puts no room last", () => {
    expect(["Room 10", null, "Room 2"].sort(compareRooms)).toEqual(["Room 2", "Room 10", null])
  })
})
