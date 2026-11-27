import type { Bill, BillCategory, CategoryGroupBudget, Debt, HouseholdSettings, IncomeSource } from "@/types/database"
import { getMonthlyIncome } from "@/lib/mock-data"
import { isOneOff, recurrenceToMonthlyMultiplier } from "@/lib/recurrence"
import { isInDeferment } from "@/lib/payoff-engine"

export const BUCKET_COLORS = {
  needs: "#5F9EA0",
  wants: "#D4A844",
  savingsDebt: "#6AAF7D",
  unclassified: "#b5a68c",
  leftover: "#e7e5e4",
}

export const TARGETS = { needs: 50, wants: 30, savingsDebt: 20 }

export interface Buckets {
  income: number
  needs: number
  wants: number
  savingsDebt: number
  unclassified: number
}

export function classificationOf(
  categoryName: string | null | undefined,
  categories: BillCategory[],
): "need" | "want" | null {
  if (!categoryName) return null
  return categories.find(c => c.name === categoryName)?.classification ?? null
}

export interface PlannedOptions {
  /** Debts treated as already eliminated (what-if) */
  excludeDebtIds?: Set<string>
  /** Freed payments from eliminated debts move into the 20% bucket
   *  (true, the realistic snowball) or disappear into unallocated (false) */
  freedToSavings?: boolean
  /** Monthly income adjustment (what-if raise / cut) */
  incomeDelta?: number
  /** Group-level weekly budgets (govern their groups) */
  groupBudgets?: CategoryGroupBudget[]
}

/**
 * The planned monthly 50/30/20 breakdown. Convention (strict rule):
 * required debt minimums are needs; anything paid above the minimum
 * counts toward the 20% savings+debt bucket.
 */
export function computePlannedBuckets(
  bills: Bill[],
  incomeSources: IncomeSource[],
  debts: Debt[],
  categories: BillCategory[],
  householdSettings: HouseholdSettings | null,
  opts: PlannedOptions = {},
): Buckets {
  const income = getMonthlyIncome(incomeSources) + (opts.incomeDelta ?? 0)
  let needs = 0, wants = 0, unclassified = 0, savingsDebt = 0

  for (const bill of bills) {
    if (isOneOff(bill)) continue
    const monthly = bill.amount * recurrenceToMonthlyMultiplier(bill)
    const cls = classificationOf(bill.category, categories)
    if (cls === "need") needs += monthly
    else if (cls === "want") wants += monthly
    else unclassified += monthly
  }

  for (const d of debts) {
    if (isInDeferment(d) || d.current_balance <= 0.01) continue
    const paying = d.actual_payment ?? d.minimum_payment
    if (opts.excludeDebtIds?.has(d.id)) {
      if (opts.freedToSavings !== false) savingsDebt += paying
      continue
    }
    needs += Math.min(paying, d.minimum_payment)
    savingsDebt += Math.max(0, paying - d.minimum_payment)
  }

  // Budgeted variable spending (groceries, gas…) counts like bills do,
  // weekly budgets normalized to monthly. Group budgets govern their
  // groups and classify by their subcategories' majority.
  const groupBudgets = opts.groupBudgets ?? []
  const governed = new Set(groupBudgets.map(g => g.group_name))
  for (const g of groupBudgets) {
    const monthly = Math.max(0, g.weekly_budget) * WEEKS_PER_MONTH
    if (monthly <= 0) continue
    const subs = categories.filter(c => c.group_name === g.group_name)
    const needCount = subs.filter(c => c.classification === "need").length
    const wantCount = subs.filter(c => c.classification === "want").length
    if (needCount > wantCount) needs += monthly
    else if (wantCount > needCount) wants += monthly
    else unclassified += monthly
  }
  for (const c of categories) {
    if (c.group_name && governed.has(c.group_name)) continue
    const budget = Math.max(0, c.weekly_budget ?? 0) * WEEKS_PER_MONTH
    if (budget <= 0) continue
    if (c.classification === "need") needs += budget
    else if (c.classification === "want") wants += budget
    else unclassified += budget
  }

  if (householdSettings?.extra_payment_type === "fixed") {
    savingsDebt += householdSettings.extra_payment_amount ?? 0
  }

  return { income, needs, wants, savingsDebt, unclassified }
}

export const WEEKS_PER_MONTH = 52 / 12

/**
 * Sum of weekly spending budgets. A group budget governs its whole
 * group — subcategory budgets under a budgeted group are breakdown
 * detail, not additive.
 */
export function totalWeeklyBudget(categories: BillCategory[], groupBudgets: CategoryGroupBudget[] = []): number {
  const governed = new Set(groupBudgets.map(g => g.group_name))
  let total = groupBudgets.reduce((sum, g) => sum + Math.max(0, g.weekly_budget), 0)
  for (const c of categories) {
    if (c.group_name && governed.has(c.group_name)) continue
    total += Math.max(0, c.weekly_budget ?? 0)
  }
  return total
}

export const pctOf = (b: Buckets, v: number) => b.income > 0 ? (v / b.income) * 100 : 0

/** Within half a point of every target (needs/wants under, savings over) */
export function meetsTargets(b: Buckets): boolean {
  if (b.income <= 0) return false
  return pctOf(b, b.needs) <= TARGETS.needs + 0.5
    && pctOf(b, b.wants) <= TARGETS.wants + 0.5
    && pctOf(b, b.savingsDebt) >= TARGETS.savingsDebt - 0.5
}
