/** Saves text as a file; a CSV unless `type` says otherwise (a .txt report). */
export function downloadCsv(csvContent: string, fileName: string, type = "text/csv;charset=utf-8;"): void {
  const blob = new Blob([csvContent], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}
