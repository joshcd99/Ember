import { useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts"
import { useAppData } from "@/contexts/DataContext"
import { FiftyThirtyTwentyCard } from "@/components/FiftyThirtyTwentyCard"
import {
  BUCKET_COLORS,
  TARGETS,
  WEEKS_PER_MONTH,
  computePlannedBuckets,
  meetsTargets,
  pctOf,
  totalWeeklyBudget,
  type Buckets,
} from "@/lib/fifty-thirty-twenty"
import { splitByGroup } from "@/lib/debt-groups"
import { calculatePayoff, type Strategy } from "@/lib/payoff-engine"
import { getMonthlyIncome, getMonthlyBills, getMonthlyMinimums } from "@/lib/mock-data"
import { formatCurrency, formatCurrencyExact, cn } from "@/lib/utils"
import type { Debt } from "@/types/database"
import { ArrowRight, Check, FlaskConical, Milestone, Target } from "lucide-react"

const MONTH_LABEL = (monthsFromNow: number) => {
  const d = new Date()
  d.setMonth(d.getMonth() + monthsFromNow)
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" })
}

/** One selectable what-if line: a single debt or a whole debt group */
interface DebtChoice {
  key: string
  label: string
  debtIds: string[]
  monthlyPayment: number
  payoffMonth: number | null
}

export function FiftyThirtyTwenty() {
  const { bills, incomeSources, debts, billCategories, groupBudgets, householdSettings, loading } = useAppData()

  const [eliminated, setEliminated] = useState<Set<string>>(new Set())
  const [freedToSavings, setFreedToSavings] = useState(true)
  const [incomeDelta, setIncomeDelta] = useState("")

  // Projection under the saved strategy, for payoff dates and milestones
  const projection = useMemo(() => {
    if (debts.length === 0) return null
    const strategy = (householdSettings?.preferred_strategy ?? "avalanche") as Strategy
    const extraType = householdSettings?.extra_payment_type ?? "fixed"
    const extraAmount = householdSettings?.extra_payment_amount ?? 0
    const freeCash = Math.max(0, getMonthlyIncome(incomeSources) - getMonthlyBills(bills) - totalWeeklyBudget(billCategories, groupBudgets) * WEEKS_PER_MONTH - getMonthlyMinimums(debts))
    const extra = extraType === "percent_of_free_cash"
      ? Math.max(0, Math.floor(freeCash * (extraAmount / 100)))
      : extraAmount
    return calculatePayoff(debts, strategy, extra, null, householdSettings?.custom_debt_order)
  }, [debts, bills, billCategories, groupBudgets, incomeSources, householdSettings])

  const payoffMonthFor = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of projection?.debtPayoffOrder ?? []) map.set(e.id, e.month)
    return map
  }, [projection])

  // Groups collapse to one checkbox; eliminating one eliminates all members
  const choices: DebtChoice[] = useMemo(() => {
    const { ungrouped, groups } = splitByGroup(debts.filter(d => d.current_balance > 0.01))
    const payment = (d: Debt) => d.actual_payment ?? d.minimum_payment
    const rows: DebtChoice[] = [
      ...groups.map(g => ({
        key: `group:${g.name}`,
        label: `${g.name} (${g.debts.length} loans)`,
        debtIds: g.debts.map(d => d.id),
        monthlyPayment: g.totalPayment,
        payoffMonth: g.debts.every(d => payoffMonthFor.has(d.id))
          ? Math.max(...g.debts.map(d => payoffMonthFor.get(d.id)!))
          : null,
      })),
      ...ungrouped.map(d => ({
        key: d.id,
        label: d.name,
        debtIds: [d.id],
        monthlyPayment: payment(d),
        payoffMonth: payoffMonthFor.get(d.id) ?? null,
      })),
    ]
    return rows.sort((a, b) => b.monthlyPayment - a.monthlyPayment)
  }, [debts, payoffMonthFor])

  const current: Buckets = useMemo(
    () => computePlannedBuckets(bills, incomeSources, debts, billCategories, householdSettings, { groupBudgets }),
    [bills, incomeSources, debts, billCategories, groupBudgets, householdSettings]
  )

  const scenario: Buckets = useMemo(() => {
    const excludeDebtIds = new Set<string>()
    for (const c of choices) {
      if (eliminated.has(c.key)) for (const id of c.debtIds) excludeDebtIds.add(id)
    }
    return computePlannedBuckets(bills, incomeSources, debts, billCategories, householdSettings, {
      excludeDebtIds,
      freedToSavings,
      incomeDelta: Number(incomeDelta) || 0,
      groupBudgets,
    })
  }, [bills, incomeSources, debts, billCategories, groupBudgets, householdSettings, choices, eliminated, freedToSavings, incomeDelta])

  const hasScenario = eliminated.size > 0 || (Number(incomeDelta) || 0) !== 0

  // Milestones: replay the projection's payoff order; at each payoff,
  // the freed payment rolls into the 20% bucket
  const milestones = useMemo(() => {
    if (!projection || !projection.paidOff) return []
    const done = new Set<string>()
    const out: Array<{ month: number; names: string[]; buckets: Buckets; hits: boolean }> = []
    const events = [...projection.debtPayoffOrder].sort((a, b) => a.month - b.month)
    // Group events landing in the same month
    const byMonth = new Map<number, string[]>()
    const idsByMonth = new Map<number, string[]>()
    for (const e of events) {
      const d = debts.find(db => db.id === e.id)
      const label = d?.group_name?.trim() || e.name
      const names = byMonth.get(e.month) ?? []
      if (!names.includes(label)) names.push(label)
      byMonth.set(e.month, names)
      const ids = idsByMonth.get(e.month) ?? []
      ids.push(e.id)
      idsByMonth.set(e.month, ids)
    }
    for (const month of [...byMonth.keys()].sort((a, b) => a - b)) {
      for (const id of idsByMonth.get(month)!) done.add(id)
      const buckets = computePlannedBuckets(bills, incomeSources, debts, billCategories, householdSettings, {
        excludeDebtIds: new Set(done),
        freedToSavings: true,
        groupBudgets,
      })
      out.push({ month, names: byMonth.get(month)!, buckets, hits: meetsTargets(buckets) })
    }
    return out
  }, [projection, debts, bills, incomeSources, billCategories, groupBudgets, householdSettings])

  const firstHit = milestones.find(m => m.hits)
  const alreadyThere = meetsTargets(current)

  if (loading) {
    return <div className="animate-pulse text-muted-foreground py-12 text-center">Loading...</div>
  }

  const scenarioSegments = [
    { key: "needs", name: "Needs", value: scenario.needs, color: BUCKET_COLORS.needs },
    { key: "wants", name: "Wants", value: scenario.wants, color: BUCKET_COLORS.wants },
    { key: "savingsDebt", name: "Savings + extra debt", value: scenario.savingsDebt, color: BUCKET_COLORS.savingsDebt },
    { key: "unclassified", name: "Unsorted", value: scenario.unclassified, color: BUCKET_COLORS.unclassified },
    {
      key: "leftover",
      name: "Unallocated",
      value: Math.max(0, scenario.income - scenario.needs - scenario.wants - scenario.savingsDebt - scenario.unclassified),
      color: BUCKET_COLORS.leftover,
    },
  ].filter(s => s.value > 0.005)

  const deltaRow = (name: string, color: string, curV: number, scenV: number, target: number, overIsBad: boolean) => {
    const curP = pctOf(current, curV)
    const scenP = pctOf(scenario, scenV)
    const scenOff = overIsBad ? scenP > target + 0.5 : scenP < target - 0.5
    return (
      <div key={name} className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
          <span className="truncate">{name}</span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0 tabular-nums">
          <span className="text-muted-foreground">{curP.toFixed(0)}%</span>
          <ArrowRight className="h-3 w-3 text-muted-foreground" />
          <span className={cn("font-semibold", scenOff ? "text-warning" : "text-success")}>{scenP.toFixed(0)}%</span>
          <span className="text-xs text-muted-foreground">/ {target}%</span>
        </span>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-3xl flex items-center gap-2">
          <Target className="h-7 w-7 text-muted-foreground" />
          50 / 30 / 20
        </h1>
        <p className="text-muted-foreground mt-1">
          Needs under half, wants under a third, a fifth toward the future — and the road there.
        </p>
      </div>

      <FiftyThirtyTwentyCard />

      {/* What-if explorer */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FlaskConical className="h-5 w-5 text-muted-foreground" />
            What if…
          </CardTitle>
          <CardDescription>
            Knock out debts or change income and watch the split move. Payoff dates
            come from your current strategy.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            {choices.map(c => {
              const checked = eliminated.has(c.key)
              return (
                <label
                  key={c.key}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg border px-3 py-2 cursor-pointer transition-colors",
                    checked ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setEliminated(prev => {
                      const next = new Set(prev)
                      if (next.has(c.key)) next.delete(c.key)
                      else next.add(c.key)
                      return next
                    })}
                    className="h-4 w-4 accent-[#5F9EA0]"
                  />
                  <span className="flex-1 text-sm min-w-0 truncate">{c.label}</span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {formatCurrencyExact(c.monthlyPayment)}/mo
                    {c.payoffMonth != null && <> · gone {MONTH_LABEL(c.payoffMonth)}</>}
                  </span>
                </label>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Freed payments go to:</span>
              {[true, false].map(v => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => setFreedToSavings(v)}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-xs border transition-colors",
                    freedToSavings === v
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-primary/50"
                  )}
                >
                  {v ? "Savings & extra debt" : "Unallocated"}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Income change:</span>
              <div className="relative w-28">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <Input
                  type="number"
                  placeholder="+500"
                  value={incomeDelta}
                  onChange={e => setIncomeDelta(e.target.value)}
                  className="h-8 pl-7 text-sm"
                />
              </div>
              <span className="text-xs text-muted-foreground">/mo</span>
            </div>
          </div>

          {hasScenario ? (
            <div className="flex flex-col sm:flex-row items-center gap-4 pt-2 border-t border-border">
              <div className="h-36 w-36 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={scenarioSegments} dataKey="value" nameKey="name" innerRadius={40} outerRadius={64} paddingAngle={2} strokeWidth={0}>
                      {scenarioSegments.map(s => <Cell key={s.key} fill={s.color} />)}
                    </Pie>
                    <Tooltip
                      formatter={(value) => formatCurrency(Number(value))}
                      contentStyle={{
                        backgroundColor: "var(--card)",
                        borderColor: "var(--border)",
                        borderRadius: "0.5rem",
                        color: "var(--fg)",
                        fontSize: "12px",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 w-full space-y-2">
                {deltaRow("Needs", BUCKET_COLORS.needs, current.needs, scenario.needs, TARGETS.needs, true)}
                {deltaRow("Wants", BUCKET_COLORS.wants, current.wants, scenario.wants, TARGETS.wants, true)}
                {deltaRow("Savings + extra debt", BUCKET_COLORS.savingsDebt, current.savingsDebt, scenario.savingsDebt, TARGETS.savingsDebt, false)}
                {meetsTargets(scenario) && (
                  <p className="text-sm text-success flex items-center gap-1.5">
                    <Check className="h-4 w-4" /> This scenario hits 50/30/20.
                  </p>
                )}
                {(Number(incomeDelta) || 0) !== 0 && (
                  <p className="text-xs text-muted-foreground">
                    Income: {formatCurrency(current.income)} → {formatCurrency(scenario.income)}/mo
                  </p>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Check off a debt or add an income change to see the scenario.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Milestones */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Milestone className="h-5 w-5 text-muted-foreground" />
            The road to 50/30/20
          </CardTitle>
          <CardDescription>
            As each debt falls off under your current strategy, its payment rolls
            into the savings bucket — here's how the split evolves.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {alreadyThere && (
            <p className="text-sm text-success flex items-center gap-1.5">
              <Check className="h-4 w-4" /> You're already at 50/30/20. Keep it burning.
            </p>
          )}
          {!projection?.paidOff && (
            <p className="text-sm text-muted-foreground">
              The current projection never finishes paying off, so milestones can't
              be computed — check for debts with payments that don't cover interest.
            </p>
          )}
          {milestones.map(m => (
            <div
              key={m.month}
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2",
                m === firstHit ? "border-success bg-success/5" : "border-border"
              )}
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {MONTH_LABEL(m.month)} — {m.names.join(", ")} paid off
                </p>
                {m === firstHit && (
                  <p className="text-xs text-success font-medium">🎯 You reach 50/30/20 here</p>
                )}
              </div>
              <span className="text-xs tabular-nums shrink-0">
                <span style={{ color: BUCKET_COLORS.needs }}>{pctOf(m.buckets, m.buckets.needs).toFixed(0)}%</span>
                {" / "}
                <span style={{ color: BUCKET_COLORS.wants }}>{pctOf(m.buckets, m.buckets.wants).toFixed(0)}%</span>
                {" / "}
                <span style={{ color: BUCKET_COLORS.savingsDebt }}>{pctOf(m.buckets, m.buckets.savingsDebt).toFixed(0)}%</span>
              </span>
            </div>
          ))}
          {projection?.paidOff && !firstHit && !alreadyThere && milestones.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Even debt-free, the split doesn't reach 50/30/20 — the gap is in the
              bills, not the debts. Try the what-if income change above.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
