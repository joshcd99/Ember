import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts"
import { useAuth } from "@/contexts/AuthContext"
import { useAppData } from "@/contexts/DataContext"
import { supabase } from "@/lib/supabase"
import { formatCurrency, cn } from "@/lib/utils"
import { BUCKET_COLORS, TARGETS, classificationOf, computePlannedBuckets, type Buckets } from "@/lib/fifty-thirty-twenty"
import { AddCategory } from "@/components/AddCategory"
import { ChevronDown, PieChart as PieIcon } from "lucide-react"

/**
 * The 50/30/20 rule, drawn against reality: needs ≤ 50% of income,
 * wants ≤ 30%, savings + extra debt ≥ 20%. Planned mode works from
 * income sources, bills, and debt payments; actual mode works from the
 * month's reviewed bank transactions.
 */
export function FiftyThirtyTwentyCard() {
  const { useMockMode, householdId } = useAuth()
  const { bills, incomeSources, debts, billCategories, groupBudgets, householdSettings, updateBillCategory } = useAppData()
  const [mode, setMode] = useState<"planned" | "actual">("planned")
  const [sorterOpen, setSorterOpen] = useState(false)

  const planned: Buckets = useMemo(
    () => computePlannedBuckets(bills, incomeSources, debts, billCategories, householdSettings, { groupBudgets }),
    [bills, incomeSources, debts, billCategories, groupBudgets, householdSettings]
  )

  // Actual month-to-date, from reviewed bank transactions
  const [actual, setActual] = useState<Buckets | null>(null)
  useEffect(() => {
    if (useMockMode || !householdId || mode !== "actual") return
    let cancelled = false
    ;(async () => {
      const monthStart = new Date()
      monthStart.setDate(1)
      const [txnRes, revRes] = await Promise.all([
        supabase
          .from("simplefin_transactions")
          .select("id, amount")
          .eq("household_id", householdId)
          .eq("pending", false)
          .gte("posted", monthStart.toISOString().slice(0, 10))
          .limit(2000),
        supabase
          .from("txn_reviews")
          .select("sf_txn_id, kind, bill_id, debt_id, category, splits")
          .eq("household_id", householdId)
          .limit(5000),
      ])
      if (cancelled) return
      const amounts = new Map((txnRes.data ?? []).map(t => [t.id, Math.abs(Number(t.amount))]))
      const b: Buckets = { income: 0, needs: 0, wants: 0, savingsDebt: 0, unclassified: 0 }
      // Strict 50/30/20: the required minimum of a debt payment is a need;
      // only what's paid above the minimum earns the 20% bucket
      const paidPerDebt = new Map<string, number>()
      let unlinkedDebtPaid = 0
      for (const r of revRes.data ?? []) {
        const amt = amounts.get(r.sf_txn_id)
        if (!amt) continue // not in this month
        if (r.kind === "income") b.income += amt
        else if (r.kind === "debt") {
          if (r.debt_id) paidPerDebt.set(r.debt_id, (paidPerDebt.get(r.debt_id) ?? 0) + amt)
          else unlinkedDebtPaid += amt
        }
        else if (r.kind === "split") {
          for (const p of r.splits ?? []) {
            if (p.kind === "income") b.income += p.amount
            else if (p.kind === "debt") {
              if (p.debt_id) paidPerDebt.set(p.debt_id, (paidPerDebt.get(p.debt_id) ?? 0) + p.amount)
              else unlinkedDebtPaid += p.amount
            } else {
              const categoryName = p.kind === "bill" ? bills.find(bl => bl.id === p.bill_id)?.category : p.category
              const cls = classificationOf(categoryName, billCategories)
              if (cls === "need") b.needs += p.amount
              else if (cls === "want") b.wants += p.amount
              else b.unclassified += p.amount
            }
          }
        }
        else if (r.kind === "spending" || r.kind === "bill") {
          const categoryName = r.kind === "bill"
            ? bills.find(bl => bl.id === r.bill_id)?.category
            : r.category
          const cls = classificationOf(categoryName, billCategories)
          if (cls === "need") b.needs += amt
          else if (cls === "want") b.wants += amt
          else b.unclassified += amt
        }
      }
      for (const [debtId, paid] of paidPerDebt) {
        const minimum = debts.find(d => d.id === debtId)?.minimum_payment ?? paid
        const minPart = Math.min(paid, minimum)
        b.needs += minPart
        b.savingsDebt += paid - minPart
      }
      // A payment not linked to a tracked debt: assume it's a required
      // minimum (the conservative reading)
      b.needs += unlinkedDebtPaid
      setActual(b)
    })()
    return () => { cancelled = true }
  }, [useMockMode, householdId, mode, bills, debts, billCategories])

  if (useMockMode) return null

  const data = mode === "planned" ? planned : actual
  const income = data?.income ?? 0
  const pct = (v: number) => income > 0 ? (v / income) * 100 : 0

  const leftover = data ? Math.max(0, income - data.needs - data.wants - data.savingsDebt - data.unclassified) : 0
  const overspent = data ? Math.min(0, income - data.needs - data.wants - data.savingsDebt - data.unclassified) : 0

  const segments = data ? [
    { key: "needs", name: "Needs", value: data.needs, color: BUCKET_COLORS.needs },
    { key: "wants", name: "Wants", value: data.wants, color: BUCKET_COLORS.wants },
    { key: "savingsDebt", name: "Savings + extra debt", value: data.savingsDebt, color: BUCKET_COLORS.savingsDebt },
    { key: "unclassified", name: "Unsorted", value: data.unclassified, color: BUCKET_COLORS.unclassified },
    { key: "leftover", name: "Unallocated", value: leftover, color: BUCKET_COLORS.leftover },
  ].filter(s => s.value > 0.005) : []

  const rows: Array<{ name: string; value: number; target: number; color: string; overIsBad: boolean }> = data ? [
    { name: "Needs", value: data.needs, target: TARGETS.needs, color: BUCKET_COLORS.needs, overIsBad: true },
    { name: "Wants", value: data.wants, target: TARGETS.wants, color: BUCKET_COLORS.wants, overIsBad: true },
    { name: "Savings + extra debt", value: data.savingsDebt, target: TARGETS.savingsDebt, color: BUCKET_COLORS.savingsDebt, overIsBad: false },
  ] : []

  const unsortedCategories = billCategories.filter(c => !c.classification)

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <PieIcon className="h-5 w-5 text-muted-foreground" />
            50 / 30 / 20
          </CardTitle>
          <div className="flex items-center gap-1.5">
            {(["planned", "actual"] as const).map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  "px-2.5 py-1 rounded-full text-xs border transition-colors",
                  mode === m
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:border-primary/50"
                )}
              >
                {m === "planned" ? "Planned" : "This month"}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {mode === "planned"
            ? "Your monthly plan: income sources, bills, and debt payments."
            : "Month to date, from your reviewed bank transactions."}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {mode === "actual" && !actual && (
          <p className="text-sm text-muted-foreground animate-pulse">Crunching this month…</p>
        )}

        {data && income <= 0 && (
          <p className="text-sm text-muted-foreground">
            {mode === "planned"
              ? "Add income sources to see the breakdown."
              : "No reviewed income deposits yet this month — match your paychecks in the Daily Review first."}
          </p>
        )}

        {data && income > 0 && (
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="h-40 w-40 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={segments}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={45}
                    outerRadius={70}
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {segments.map(s => <Cell key={s.key} fill={s.color} />)}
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
              {rows.map(row => {
                const p = pct(row.value)
                const over = p > row.target + 0.5
                const under = p < row.target - 0.5
                const offTarget = row.overIsBad ? over : under
                return (
                  <div key={row.name} className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: row.color }} />
                      <span className="truncate">{row.name}</span>
                    </span>
                    <span className="text-right shrink-0">
                      <span className={cn("font-semibold tabular-nums", offTarget ? "text-warning" : "text-success")}>
                        {p.toFixed(0)}%
                      </span>
                      <span className="text-muted-foreground text-xs"> / {row.target}% · {formatCurrency(row.value)}</span>
                    </span>
                  </div>
                )
              })}
              {data.unclassified > 0.005 && (
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(data.unclassified)} in unsorted categories — sort them below to sharpen the chart.
                </p>
              )}
              {leftover > 0.005 && (
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(leftover)} ({pct(leftover).toFixed(0)}%) unallocated — fuel for the 20% bucket.
                </p>
              )}
              {overspent < -0.005 && (
                <p className="text-xs text-destructive">
                  {formatCurrency(-overspent)} over income{mode === "planned" ? " in the plan" : " so far"}.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Needs/wants sorter */}
        <div className="pt-2 border-t border-border">
          <button
            type="button"
            onClick={() => setSorterOpen(o => !o)}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !sorterOpen && "-rotate-90")} />
            Sort categories into needs and wants
            {unsortedCategories.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-warning/15 text-warning text-[10px] font-medium">
                {unsortedCategories.length} unsorted
              </span>
            )}
          </button>
          {sorterOpen && (
            <div className="mt-2 space-y-1.5">
              {[...billCategories]
                .sort((a, b) => (a.group_name ?? "￿").localeCompare(b.group_name ?? "￿") || a.name.localeCompare(b.name))
                .map(cat => (
                <div key={cat.id} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm min-w-0">
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                    <span className="truncate">{cat.name}</span>
                    {cat.group_name && cat.group_name !== cat.name && (
                      <span className="text-[10px] text-muted-foreground/60 truncate">{cat.group_name}</span>
                    )}
                  </span>
                  <div className="flex gap-1 shrink-0">
                    {(["need", "want"] as const).map(cls => (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => updateBillCategory(cat.id, { classification: cat.classification === cls ? null : cls })}
                        className={cn(
                          "px-2 py-0.5 rounded-full text-[11px] border transition-colors",
                          cat.classification === cls
                            ? cls === "need"
                              ? "border-primary bg-primary/15 text-foreground"
                              : "border-warning bg-warning/15 text-foreground"
                            : "border-border bg-card text-muted-foreground hover:border-primary/50"
                        )}
                      >
                        {cls === "need" ? "Need" : "Want"}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <AddCategory />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
