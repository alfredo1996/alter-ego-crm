import { StatusPill } from "@alter-ego/ui/page/status-pill"
import { useTranslations } from "next-intl"

import { wordsOf } from "../words"

import type { Cell } from "../rent"
import type { Tone } from "@alter-ego/ui/page/status-pill"

const TONE: Record<Cell["status"], Tone> = { paid: "success", partial: "warning", missing: "danger", "not-yet": "neutral", "due-later": "neutral", outside: "neutral" }

export function StatusBadge({ cell }: { cell: Cell }) {
  const { statusWord } = wordsOf(useTranslations("rent"))
  return <StatusPill tone={TONE[cell.status]} className="whitespace-nowrap">{statusWord(cell)}</StatusPill>
}
