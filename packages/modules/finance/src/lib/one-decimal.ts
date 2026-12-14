/** A share with one decimal in the app's language: "47.8" or "47,8". */
export const oneDecimal = (n: number, locale: string) => n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
