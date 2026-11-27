import type { Debt, IncomeSource, Bill, Transaction, Checkin, SavingsAccount, BillCategory } from "@/types/database"
import { recurrenceToMonthlyMultiplier, getNextDueDate, normalizeRecurrence , isOneOff } from "@/lib/recurrence"
import { startOfDay, addDays, addWeeks, addMonths, addYears } from "date-fns"
import { DEFAULT_BILL_CATEGORIES } from "@/lib/bill-categories"
import { isInDeferment } from "@/lib/payoff-engine"

export const mockDebts: Debt[] = [
  {
    id: "1",
    household_id: "mock-household",
    name: "Chase Visa",
    debt_type: "credit_card",
    current_balance: 4200,
    starting_balance: 6500,
    interest_rate: 0.2199,
    minimum_payment: 95,
    due_day: 15,
    created_at: "2025-06-01T00:00:00Z",
    last_verified_at: "2026-01-10T00:00:00Z",
  },
  {
    id: "2",
    household_id: "mock-household",
    name: "Student Loan",
    debt_type: "student_loan",
    current_balance: 12800,
    starting_balance: 18000,
    interest_rate: 0.055,
    minimum_payment: 180,
    due_day: 1,
    created_at: "2025-06-01T00:00:00Z",
    last_verified_at: "2025-12-01T00:00:00Z",
  },
  {
    id: "3",
    household_id: "mock-household",
    name: "Car Loan",
    debt_type: "auto_loan",
    current_balance: 8400,
    starting_balance: 15000,
    interest_rate: 0.069,
    minimum_payment: 285,
    due_day: 20,
    created_at: "2025-06-01T00:00:00Z",
    last_verified_at: "2026-02-01T00:00:00Z",
  },
  {
    id: "4",
    household_id: "mock-household",
    name: "Amex Blue",
    debt_type: "credit_card",
    current_balance: 1100,
    starting_balance: 2200,
    interest_rate: 0.1799,
    minimum_payment: 35,
    due_day: 28,
    created_at: "2025-06-01T00:00:00Z",
    last_verified_at: "2026-02-15T00:00:00Z",
  },
  {
    id: "5",
    household_id: "mock-household",
    name: "Amazon Card",
    debt_type: "credit_card",
    current_balance: 3360,
    starting_balance: 3360,
    interest_rate: 0.3299,
    minimum_payment: 76.34,
    due_day: 10,
    created_at: "2025-09-15T00:00:00Z",
    last_verified_at: "2026-02-20T00:00:00Z",
    actual_payment: 150,
    promos: [
      {
        id: "mock-promo-5a",
        household_id: "mock-household",
        debt_id: "5",
        label: "Furniture purchase",
        promo_type: "deferred_interest",
        promo_apr: 0,
        promo_end_date: "2026-09-15",
        promo_balance: 3360,
        deferred_interest_accrued: 485,
        created_at: "2025-09-15T00:00:00Z",
      },
    ],
  },
  {
    id: "6",
    household_id: "mock-household",
    name: "Best Buy (Josh)",
    debt_type: "credit_card",
    current_balance: 639,
    starting_balance: 639,
    interest_rate: 0.2874,
    minimum_payment: 29,
    due_day: 5,
    created_at: "2025-12-01T00:00:00Z",
    last_verified_at: "2026-02-15T00:00:00Z",
    actual_payment: null,
    promos: [
      {
        id: "mock-promo-6a",
        household_id: "mock-household",
        debt_id: "6",
        label: "",
        promo_type: "deferred_interest",
        promo_apr: 0,
        promo_end_date: "2026-06-01",
        promo_balance: 639,
        deferred_interest_accrued: 46,
        created_at: "2025-12-01T00:00:00Z",
      },
    ],
  },
]

export const mockIncomeSources: IncomeSource[] = [
  {
    id: "1",
    household_id: "mock-household",
    name: "Day Job",
    amount: 2800,
    frequency: "biweekly",
    next_expected_date: "2026-02-27",
    is_variable: false,
  },
  {
    id: "2",
    household_id: "mock-household",
    name: "Freelance",
    amount: 600,
    frequency: "monthly",
    next_expected_date: "2026-03-01",
    is_variable: true,
  },
]

export const mockBillCategories: BillCategory[] = DEFAULT_BILL_CATEGORIES.map((c, i) => ({
  id: `cat-${i + 1}`,
  household_id: "mock-household",
  name: c.name,
  color: c.color,
  is_default: true,
  created_at: "2026-01-01T00:00:00Z",
}))

export const mockBills: Bill[] = [
  { id: "1", household_id: "mock-household", name: "Rent", amount: 1400, frequency: "monthly", next_due_date: "2026-03-01", category: "Housing", recurrence_type: "monthly", recurrence_interval: 1, recurrence_unit: "month", recurrence_end_type: "never" },
  { id: "2", household_id: "mock-household", name: "Electric", amount: 120, frequency: "monthly", next_due_date: "2026-03-05", category: "Utilities", recurrence_type: "monthly", recurrence_interval: 1, recurrence_unit: "month", recurrence_end_type: "never" },
  { id: "3", household_id: "mock-household", name: "Internet", amount: 65, frequency: "monthly", next_due_date: "2026-02-28", category: "Utilities", recurrence_type: "monthly", recurrence_interval: 1, recurrence_unit: "month", recurrence_end_type: "never" },
  { id: "4", household_id: "mock-household", name: "Phone", amount: 85, frequency: "monthly", next_due_date: "2026-03-10", category: "Utilities", recurrence_type: "monthly", recurrence_interval: 1, recurrence_unit: "month", recurrence_end_type: "never" },
  { id: "5", household_id: "mock-household", name: "Car Insurance", amount: 140, frequency: "monthly", next_due_date: "2026-03-01", category: "Insurance", recurrence_type: "monthly", recurrence_interval: 1, recurrence_unit: "month", recurrence_end_type: "never" },
  { id: "6", household_id: "mock-household", name: "Groceries", amount: 400, frequency: "monthly", next_due_date: "2026-03-01", category: "Food", recurrence_type: "monthly", recurrence_interval: 1, recurrence_unit: "month", recurrence_end_type: "never" },
]

export const mockTransactions: Transaction[] = [
  { id: "1", user_id: "mock", household_id: "mock-household", type: "debt_payment", amount: 150, label: "Extra payment - Chase Visa", date: "2026-02-20", linked_income_source_id: null, linked_debt_id: "1", is_projected: false },
  { id: "2", user_id: "mock", household_id: "mock-household", type: "income", amount: 2800, label: "Paycheck", date: "2026-02-13", linked_income_source_id: "1", linked_debt_id: null, is_projected: false },
  { id: "3", user_id: "mock", household_id: "mock-household", type: "expense", amount: 45, label: "Coffee & lunch", date: "2026-02-22", linked_income_source_id: null, linked_debt_id: null, is_projected: false },
]

export const mockCheckins: Checkin[] = [
  { id: "1", user_id: "mock", household_id: "mock-household", date: "2026-02-24", completed_at: "2026-02-24T09:00:00Z" },
  { id: "2", user_id: "mock", household_id: "mock-household", date: "2026-02-23", completed_at: "2026-02-23T10:00:00Z" },
  { id: "3", user_id: "mock", household_id: "mock-household", date: "2026-02-22", completed_at: "2026-02-22T08:30:00Z" },
  { id: "4", user_id: "mock", household_id: "mock-household", date: "2026-02-21", completed_at: "2026-02-21T11:00:00Z" },
  { id: "5", user_id: "mock", household_id: "mock-household", date: "2026-02-20", completed_at: "2026-02-20T09:15:00Z" },
  { id: "6", user_id: "mock", household_id: "mock-household", date: "2026-02-19", completed_at: "2026-02-19T08:00:00Z" },
  { id: "7", user_id: "mock", household_id: "mock-household", date: "2026-02-18", completed_at: "2026-02-18T10:30:00Z" },
]

export const mockSavingsAccount: SavingsAccount = {
  id: "mock-savings",
  household_id: "mock-household",
  current_balance: 2500,
  apy: 0.045,
  last_verified_at: "2026-02-20T00:00:00Z",
  name: "Savings",
  kind: "savings",
  created_at: "2026-01-01T00:00:00Z",
}

export function getTotalDebt(debts: Debt[]): number {
  return debts.reduce((sum, d) => sum + d.current_balance, 0)
}

export function getTotalStartingDebt(debts: Debt[]): number {
  return debts.reduce((sum, d) => sum + d.starting_balance, 0)
}

/** An item is active if its next occurrence is within one recurrence period from today */
function isCurrentlyActive(item: IncomeSource | Bill): boolean {
  const now = startOfDay(new Date())
  const next = getNextDueDate(item, now)
  if (!next) return false
  const rec = normalizeRecurrence(item)
  let periodEnd: Date
  switch (rec.unit) {
    case "day": periodEnd = addDays(now, rec.interval); break
    case "week": periodEnd = addWeeks(now, rec.interval); break
    case "month": periodEnd = addMonths(now, rec.interval); break
    case "year": periodEnd = addYears(now, rec.interval); break
  }
  return next <= periodEnd
}

export function getMonthlyIncome(sources: IncomeSource[]): number {
  return sources
    .filter(isCurrentlyActive)
    .reduce((sum, s) => sum + s.amount * recurrenceToMonthlyMultiplier(s), 0)
}

export function getMonthlyBills(bills: Bill[]): number {
  return bills
    .filter(b => isCurrentlyActive(b) && !isOneOff(b))
    .reduce((sum, b) => sum + b.amount * recurrenceToMonthlyMultiplier(b), 0)
}

export function getMonthlyMinimums(debts: Debt[]): number {
  return debts.reduce((sum, d) => {
    if (isInDeferment(d) || d.current_balance <= 0.01) return sum
    return sum + (d.actual_payment ?? d.minimum_payment)
  }, 0)
}

export function getCheckinStreak(checkins: Checkin[]): number {
  if (checkins.length === 0) return 0
  const sorted = [...checkins]
    .filter(c => c.completed_at !== null)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  let streak = 0
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  for (let i = 0; i < sorted.length; i++) {
    const checkinDate = new Date(sorted[i].date)
    checkinDate.setHours(0, 0, 0, 0)
    const expectedDate = new Date(today)
    expectedDate.setDate(expectedDate.getDate() - i)

    if (checkinDate.getTime() === expectedDate.getTime()) {
      streak++
    } else {
      break
    }
  }
  return streak
}
