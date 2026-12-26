import type { MovementPreset } from "@/components/cash-book/movement-dialog"
import type { CostDialogState } from "@/components/company-expenses/company-expense-form-dialog"
import type { InvoiceSheetState } from "@/components/crm/invoice-sheet"
import type { CashRow, SupplierDocument } from "@/lib/cash-book"
import type { CompanyExpense, CompanyLoan, CompanyMovement } from "@/types"

/**
 * The window a record of the book is edited in, for the Cash Book's rows and
 * Month End's To Chase; null once the record is gone. An invoice's sheet looks
 * its own up.
 */
export function recordDialog(
  source: CashRow["source"],
  id: string,
  data: { expenses: CompanyExpense[]; loans: CompanyLoan[]; movements: CompanyMovement[] },
) {
  if (source === "invoice") return { kind: "invoice" as const, state: { kind: "edit", invoiceId: id } satisfies InvoiceSheetState }
  if (source === "expense") {
    const expense = data.expenses.find((e) => e.id === id)
    return expense ? { kind: "cost" as const, state: { kind: "edit", expense } satisfies CostDialogState } : null
  }
  if (source === "loan") {
    const loan = data.loans.find((l) => l.id === id)
    return loan ? { kind: "loan" as const, loan } : null
  }
  const movement = data.movements.find((m) => m.id === id)
  return movement ? { kind: "movement" as const, movement } : null
}

/** Pay on a supplier invoice: Add Movement, filled in. */
export function payPreset(bill: SupplierDocument): MovementPreset {
  return {
    direction: "out",
    type: "supplier_payment",
    expenseId: bill.expense.id,
    amount: bill.owed,
    documentRef: bill.expense.documentRef,
    project: bill.expense.project,
  }
}
