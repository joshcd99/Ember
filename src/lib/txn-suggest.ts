import type { Bill, Debt, IncomeSource } from "@/types/database"
import { getOccurrencesInRange } from "@/lib/recurrence"
import { normalizeMerchant } from "@/lib/recurring-detector"

/** A synced bank transaction as the review flow sees it */
export interface ReviewTxn {
  id: string
  account_id: string
  posted: string // YYYY-MM-DD
  amount: number // signed
  description: string
}

export interface AccountInfo {
  kind: string | null
  linked_debt_id: string | null
}

export interface TxnSuggestion {
  kind: "bill" | "income" | "debt" | "transfer" | "ignore"
  refId?: string
  label: string
}

const PAYMENT_PATTERN = /payment|pymt|\bpmt\b|autopay|auto pay|thank you|thankyou|epay|bill pay/i

/** Point-of-sale purchases — never bill/debt payments for unrelated names */
const CARD_PURCHASE = /^\s*(debit card|check card|pos|visa|mastercard|purchase)\b/i

/** Payment-shaped descriptors that justify a no-name-overlap debt match */
const PAYMENT_ISH = /payment|pymt|\bpmt\b|autopay|auto pay|epay|bill pay|\bach\b|\bloan\b/i

const dayDiff = (a: string, b: string) =>
  Math.abs(new Date(a + "T00:00").getTime() - new Date(b + "T00:00").getTime()) / 86400e3

const amountClose = (actual: number, expected: number) =>
  expected > 0 && Math.abs(actual - expected) <= Math.max(expected * 0.2, 5)

/** Near-exact: the bar for matches where the description says nothing */
const amountExact = (actual: number, expected: number) =>
  expected > 0 && Math.abs(actual - expected) <= Math.max(expected * 0.005, 0.5)

/**
 * Payment processors whose descriptors say nothing about the merchant
 * ("ACH: PAYPAL" could be any subscription). A bare processor key gets
 * the amount appended, so each steady charge learns its own rule —
 * mirroring the recurring scanner's per-amount buckets.
 */
const BARE_PROCESSORS = new Set([
  "paypal", "venmo", "cash app", "cashapp", "zelle", "apple cash", "square", "sq",
  // Issuers with several cards behind one ACH descriptor
  "capital one", "capital one autopay", "synchrony", "comenity", "best buy", "citi", "chase",
])

export function ruleKeyForTxn(description: string, amount: number): string {
  const key = normalizeMerchant(description)
  if (key && BARE_PROCESSORS.has(key)) return `${key}#${Math.abs(amount).toFixed(2)}`
  return key
}

/** Any shared merchant token between a transaction and a planned item's name */
const namesOverlap = (description: string, name: string): boolean => {
  const a = new Set(normalizeMerchant(description).split(" ").filter(Boolean))
  if (a.size === 0) return false
  for (const t of normalizeMerchant(name).split(" ")) {
    if (t && a.has(t)) return true
  }
  return false
}

/**
 * Best guess at what a bank transaction is: a transfer between own
 * accounts, a planned income deposit, a planned bill, or a debt payment.
 * Card purchases and anything unrecognized return null — those are
 * spending for the user to categorize.
 */
export function suggestForTxn(
  txn: ReviewTxn,
  all: ReviewTxn[],
  accounts: Map<string, AccountInfo>,
  bills: Bill[],
  incomeSources: IncomeSource[],
  debts: Debt[],
): TxnSuggestion | null {
  const info = accounts.get(txn.account_id)
  const isLiability = info?.kind === "credit_card" || info?.kind === "loan"
  const abs = Math.abs(txn.amount)

  // Transfer: an opposite transaction of the same size in another account
  // within 3 days
  const twin = all.find(t =>
    t.id !== txn.id &&
    t.account_id !== txn.account_id &&
    Math.abs(t.amount + txn.amount) <= 1 &&
    dayDiff(t.posted, txn.posted) <= 3
  )
  if (twin && !isLiability && !(accounts.get(twin.account_id)?.kind === "credit_card" || accounts.get(twin.account_id)?.kind === "loan")) {
    return { kind: "transfer", label: "Transfer between accounts" }
  }

  // Interest and finance charges on a card only grow the balance the
  // sync already tracks; the cash leaves later via a payment. Skip them.
  if (isLiability && /interest charge|finance charge|\binterest\b/i.test(txn.description)) {
    return { kind: "ignore", label: "Interest charge — already in the balance" }
  }

  // A payment-shaped transaction on a liability account: when the cash
  // side of the same payment is also synced (a mirrored opposite amount
  // on a cash account within 3 days), that side carries the payment and
  // this one is just its reflection — counting both would double it.
  if (isLiability && PAYMENT_PATTERN.test(txn.description)) {
    const liab = (id: string) => {
      const k = accounts.get(id)?.kind
      return k === "credit_card" || k === "loan"
    }
    const cashTwin = all.find(t =>
      t.id !== txn.id &&
      !liab(t.account_id) &&
      Math.abs(t.amount + txn.amount) <= 1 &&
      dayDiff(t.posted, txn.posted) <= 3
    )
    if (cashTwin) {
      return { kind: "ignore", label: "Card payment — counted on the bank side" }
    }
    if (info?.linked_debt_id) {
      const debt = debts.find(d => d.id === info.linked_debt_id)
      if (debt) return { kind: "debt", refId: debt.id, label: `Payment on ${debt.name}` }
    }
  }

  const windowStart = new Date(txn.posted + "T00:00")
  windowStart.setDate(windowStart.getDate() - 10)
  const windowEnd = new Date(txn.posted + "T00:00")
  windowEnd.setDate(windowEnd.getDate() + 10)

  const isCardPurchase = CARD_PURCHASE.test(txn.description)

  if (!isLiability && txn.amount > 0) {
    // Deposit on a cash account → planned income nearby? A name match
    // allows loose amounts; otherwise the amount must be near-exact.
    for (const source of incomeSources) {
      const named = namesOverlap(txn.description, source.name)
      const amountOk = named
        ? amountClose(abs, source.amount)
        : source.amount > 0 && Math.abs(abs - source.amount) <= Math.max(source.amount * 0.02, 1)
      if (!amountOk) continue
      const occ = getOccurrencesInRange(source, windowStart, windowEnd)
      if (occ.some(d => dayDiff(d.toISOString().slice(0, 10), txn.posted) <= 7)) {
        return { kind: "income", refId: source.id, label: `${source.name} (planned income)` }
      }
    }
  }

  if (!isLiability && txn.amount < 0) {
    // Money out of a cash account → planned bill, or a debt payment.
    // The description has to earn the match: either it names the biller,
    // or (for ACH-style descriptors, never card purchases) the amount is
    // near-exact right at the scheduled date.
    for (const bill of bills) {
      const named = namesOverlap(txn.description, bill.name)
      if (named ? !amountClose(abs, bill.amount) : (isCardPurchase || !amountExact(abs, bill.amount))) continue
      const occ = getOccurrencesInRange(bill, windowStart, windowEnd)
      const maxDays = named ? 7 : 3
      if (occ.some(d => dayDiff(d.toISOString().slice(0, 10), txn.posted) <= maxDays)) {
        return { kind: "bill", refId: bill.id, label: `${bill.name} (planned bill)` }
      }
    }
    for (const debt of debts) {
      const expected = debt.actual_payment ?? debt.minimum_payment
      const named = namesOverlap(txn.description, debt.name)
      if (named) {
        if (!amountClose(abs, expected)) continue
      } else {
        if (isCardPurchase || !PAYMENT_ISH.test(txn.description) || !amountExact(abs, expected)) continue
      }
      const day = new Date(txn.posted + "T00:00").getDate()
      const drift = Math.min(Math.abs(day - debt.due_day), 31 - Math.abs(day - debt.due_day))
      if (drift <= (named ? 7 : 3)) {
        return { kind: "debt", refId: debt.id, label: `Payment on ${debt.name}` }
      }
    }
  }

  return null
}
