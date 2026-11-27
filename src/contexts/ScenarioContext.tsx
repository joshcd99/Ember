import { createContext, useContext, useMemo, useState, type ReactNode } from "react"
import { DataContext, useAppData } from "@/contexts/DataContext"
import type { AppData } from "@/hooks/useData"
import type { Bill, Debt, IncomeSource, SavingsAccount } from "@/types/database"

/**
 * A sandbox world: debts paid off today, large purchases made (from cash
 * or onto a card). While active, every page — dashboard, calendar,
 * debts, 50/30/20 — sees the transformed data, so the whole app becomes
 * the scenario explorer. Nothing is written; real data is untouched.
 */
export interface ScenarioPurchase {
  label: string
  amount: number
  /** "cash" or a debt id to charge it to */
  source: string
  /** Optional future date — the purchase becomes a scheduled event
   *  instead of hitting the balance today */
  date?: string | null
}

export interface Scenario {
  name: string
  paidOffDebtIds: string[]
  purchases: ScenarioPurchase[]
  /** Per-paycheck raise (or cut) on one income source */
  raise?: { sourceId: string; delta: number } | null
}

interface ScenarioState {
  scenario: Scenario | null
  setScenario: (s: Scenario | null) => void
  /** Untransformed data, for the scenario builder itself */
  rawData: AppData
}

const ScenarioContext = createContext<ScenarioState | undefined>(undefined)

const STORAGE_KEY = "ember-scenario"

function applyScenario(data: AppData, s: Scenario): AppData {
  const paidOff = new Set(s.paidOffDebtIds)
  const chargeByDebt = new Map<string, number>()
  const todayISO = new Date().toISOString().slice(0, 10)
  let cashOut = 0
  const scheduled: Bill[] = []
  for (const [i, p] of s.purchases.entries()) {
    if (!(p.amount > 0)) continue
    const future = !!p.date && p.date > todayISO
    if (p.source === "cash") {
      if (future) {
        // A future purchase is a scheduled one-off event, not a hit to
        // today's balance — the calendar and register pick it up
        scheduled.push({
          id: `scenario-purchase-${i}`,
          household_id: "",
          name: `🧪 ${p.label}`,
          amount: p.amount,
          frequency: "monthly",
          next_due_date: p.date!,
          category: "Other",
          recurrence_type: "monthly",
          recurrence_interval: 1,
          recurrence_unit: "month",
          recurrence_end_type: "after_occurrences",
          recurrence_end_occurrences: 1,
        } as Bill)
      } else {
        cashOut += p.amount
      }
    } else {
      chargeByDebt.set(p.source, (chargeByDebt.get(p.source) ?? 0) + p.amount)
    }
  }

  const incomeSources: IncomeSource[] = s.raise && s.raise.delta !== 0
    ? data.incomeSources.map(src =>
        src.id === s.raise!.sourceId
          ? { ...src, amount: Math.max(0, src.amount + s.raise!.delta) }
          : src)
    : data.incomeSources

  const debts: Debt[] = data.debts.map(d => {
    if (paidOff.has(d.id)) {
      cashOut += Math.max(0, d.current_balance)
      return { ...d, current_balance: 0 }
    }
    const charge = chargeByDebt.get(d.id)
    return charge ? { ...d, current_balance: d.current_balance + charge } : d
  })

  // Paying off debts / buying with cash drains the counted cash accounts,
  // largest balance first
  let remaining = cashOut
  const cashAccounts: SavingsAccount[] = [...data.cashAccounts]
    .sort((a, b) => b.current_balance - a.current_balance)
    .map(a => {
      if (remaining <= 0 || a.include_in_cash_flow === false) return a
      const take = Math.min(a.current_balance, remaining)
      remaining -= take
      return { ...a, current_balance: Math.round((a.current_balance - take) * 100) / 100 }
    })
  // Anything left over goes negative on the largest account, so the
  // shortfall is visible instead of silently vanishing
  if (remaining > 0 && cashAccounts.length > 0) {
    cashAccounts[0] = {
      ...cashAccounts[0],
      current_balance: Math.round((cashAccounts[0].current_balance - remaining) * 100) / 100,
    }
  }

  const savingsAccount = data.savingsAccount
    ? cashAccounts.find(a => a.id === data.savingsAccount!.id) ?? data.savingsAccount
    : data.savingsAccount

  return {
    ...data,
    debts,
    cashAccounts,
    savingsAccount,
    incomeSources,
    bills: scheduled.length > 0 ? [...data.bills, ...scheduled] : data.bills,
  }
}

export function ScenarioProvider({ children }: { children: ReactNode }) {
  const raw = useAppData()
  const [scenario, setScenarioState] = useState<Scenario | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      return saved ? (JSON.parse(saved) as Scenario) : null
    } catch {
      return null
    }
  })

  const setScenario = (s: Scenario | null) => {
    setScenarioState(s)
    try {
      if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
      else localStorage.removeItem(STORAGE_KEY)
    } catch { /* per-browser convenience only */ }
  }

  const data = useMemo(() => (scenario ? applyScenario(raw, scenario) : raw), [raw, scenario])

  return (
    <ScenarioContext.Provider value={{ scenario, setScenario, rawData: raw }}>
      <DataContext.Provider value={data}>{children}</DataContext.Provider>
    </ScenarioContext.Provider>
  )
}

export function useScenario(): ScenarioState {
  const ctx = useContext(ScenarioContext)
  if (!ctx) throw new Error("useScenario must be used within ScenarioProvider")
  return ctx
}
