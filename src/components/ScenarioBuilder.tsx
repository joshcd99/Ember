import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useScenario, type Scenario, type ScenarioPurchase } from "@/contexts/ScenarioContext"
import { splitByGroup } from "@/lib/debt-groups"
import { recurrenceToMonthlyMultiplier } from "@/lib/recurrence"
import { formatCurrency, formatCurrencyExact, cn } from "@/lib/utils"
import { FlaskConical, Plus, X } from "lucide-react"

interface PurchaseDraft {
  label: string
  amount: string
  source: string
  date: string
}

/**
 * Builds a sandbox scenario — pay off debts, make large purchases — and
 * turns it on for the whole app: dashboard, calendar, debts, 50/30/20
 * all render the hypothetical world until you exit.
 */
export function ScenarioBuilder() {
  const { scenario, setScenario, rawData } = useScenario()
  const { debts, cashAccounts, incomeSources } = rawData

  const [paidOff, setPaidOff] = useState<Set<string>>(new Set(scenario?.paidOffDebtIds ?? []))
  const [purchases, setPurchases] = useState<PurchaseDraft[]>(
    scenario?.purchases.map(p => ({ label: p.label, amount: String(p.amount), source: p.source, date: p.date ?? "" })) ?? []
  )
  const [raiseSource, setRaiseSource] = useState(scenario?.raise?.sourceId ?? "")
  // Entered annually (matching the Scenarios sliders); stored per-paycheck
  const [raiseAnnual, setRaiseAnnual] = useState(() => {
    if (!scenario?.raise?.delta) return ""
    const src = rawData.incomeSources.find(x => x.id === scenario.raise!.sourceId)
    if (!src) return ""
    return String(Math.round(scenario.raise.delta * recurrenceToMonthlyMultiplier(src) * 12))
  })

  // Keep drafts in sync when the scenario is exited elsewhere (banner)
  useEffect(() => {
    if (!scenario) {
      setPaidOff(new Set())
      setPurchases([])
      setRaiseSource("")
      setRaiseAnnual("")
    }
  }, [scenario])

  const { ungrouped, groups } = splitByGroup(debts.filter(d => d.current_balance > 0.01))
  const choices = [
    ...groups.map(g => ({ key: g.name, label: `${g.name} (${g.debts.length} loans)`, ids: g.debts.map(d => d.id), balance: g.totalBalance })),
    ...ungrouped.map(d => ({ key: d.id, label: d.name, ids: [d.id], balance: d.current_balance })),
  ].sort((a, b) => b.balance - a.balance)

  const cards = debts
    .filter(d => (d.debt_type === "credit_card" || d.debt_type === "bnpl") && !paidOffHasAll(d.id))
    .sort((a, b) => a.name.localeCompare(b.name))

  function paidOffHasAll(debtId: string): boolean {
    return paidOff.has(debtId) || [...paidOff].some(key => choices.find(c => c.key === key)?.ids.includes(debtId))
  }

  const todayISO = new Date().toISOString().slice(0, 10)
  const payoffCost = choices.filter(c => paidOff.has(c.key)).reduce((s, c) => s + c.balance, 0)
  const cashPurchases = purchases
    .filter(p => p.source === "cash" && !(p.date && p.date > todayISO))
    .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const scheduledPurchases = purchases
    .filter(p => p.source === "cash" && p.date && p.date > todayISO)
    .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const totalCash = cashAccounts.filter(a => a.include_in_cash_flow !== false).reduce((s, a) => s + a.current_balance, 0)
  const cashAfter = totalCash - payoffCost - cashPurchases
  const hasAnything = paidOff.size > 0 || purchases.some(p => Number(p.amount) > 0) || (!!raiseSource && (Number(raiseAnnual) || 0) !== 0)

  const activate = () => {
    const ids = new Set<string>()
    for (const c of choices) {
      if (paidOff.has(c.key)) for (const id of c.ids) ids.add(id)
    }
    const parts: string[] = []
    if (ids.size > 0) parts.push(`${paidOff.size} debt${paidOff.size === 1 ? "" : "s"} paid off`)
    const realPurchases: ScenarioPurchase[] = purchases
      .filter(p => Number(p.amount) > 0)
      .map(p => ({ label: p.label.trim() || "Purchase", amount: Number(p.amount), source: p.source || "cash", date: p.date || null }))
    if (realPurchases.length > 0) parts.push(realPurchases.map(p => p.label).join(", "))
    const annual = Number(raiseAnnual) || 0
    const raiseSrc = incomeSources.find(x => x.id === raiseSource)
    const checksPerYear = raiseSrc ? recurrenceToMonthlyMultiplier(raiseSrc) * 12 : 0
    const delta = raiseSrc && annual !== 0 && checksPerYear > 0
      ? Math.round((annual / checksPerYear) * 100) / 100
      : 0
    const raise = raiseSource && delta !== 0 ? { sourceId: raiseSource, delta } : null
    if (raise) parts.push(`${annual > 0 ? "+" : ""}${formatCurrency(annual)}/yr ${annual > 0 ? "raise" : "cut"}`)
    const s: Scenario = {
      name: parts.join(" + ") || "What-if",
      paidOffDebtIds: [...ids],
      purchases: realPurchases,
      raise,
    }
    setScenario(s)
  }

  return (
    <Card className={cn(scenario && "border-[#8B7EB8] ring-1 ring-[#8B7EB8]/40")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <FlaskConical className="h-5 w-5 text-muted-foreground" />
          Sandbox scenario
        </CardTitle>
        <CardDescription>
          Pay off debts, make a big purchase — then browse the whole app
          (dashboard, calendar, 50/30/20) as if it already happened.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Pay off today (from cash)</p>
          {choices.map(c => (
            <label
              key={c.key}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border px-3 py-2 cursor-pointer transition-colors",
                paidOff.has(c.key) ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
              )}
            >
              <input
                type="checkbox"
                checked={paidOff.has(c.key)}
                onChange={() => setPaidOff(prev => {
                  const next = new Set(prev)
                  if (next.has(c.key)) next.delete(c.key)
                  else next.add(c.key)
                  return next
                })}
                className="h-4 w-4 accent-[#5F9EA0]"
              />
              <span className="flex-1 text-sm min-w-0 truncate">{c.label}</span>
              <span className="text-xs text-muted-foreground shrink-0">{formatCurrency(c.balance)}</span>
            </label>
          ))}
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Large purchases</p>
          {purchases.map((p, i) => (
            <div key={i} className="flex flex-wrap items-center gap-1.5">
              <Input
                value={p.label}
                onChange={e => setPurchases(ps => ps.map((x, xi) => xi === i ? { ...x, label: e.target.value } : x))}
                placeholder="New couch"
                className="h-8 flex-1 min-w-[120px] text-sm"
              />
              <div className="relative w-28">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <Input
                  type="number"
                  value={p.amount}
                  onChange={e => setPurchases(ps => ps.map((x, xi) => xi === i ? { ...x, amount: e.target.value } : x))}
                  placeholder="1,500"
                  className="h-8 pl-7 text-sm"
                />
              </div>
              <select
                value={p.source}
                onChange={e => setPurchases(ps => ps.map((x, xi) => xi === i ? { ...x, source: e.target.value } : x))}
                className="h-8 rounded-lg border border-input bg-card px-2 text-sm text-foreground"
              >
                <option value="cash">From cash</option>
                {cards.map(d => <option key={d.id} value={d.id}>On {d.name}</option>)}
              </select>
              <input
                type="date"
                value={p.date}
                min={todayISO}
                onChange={e => setPurchases(ps => ps.map((x, xi) => xi === i ? { ...x, date: e.target.value } : x))}
                title="Optional: a future date makes this a scheduled event instead of spending today"
                className="h-8 rounded-lg border border-input bg-card px-2 text-sm text-foreground"
              />
              <button type="button" onClick={() => setPurchases(ps => ps.filter((_, xi) => xi !== i))} className="text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setPurchases(ps => [...ps, { label: "", amount: "", source: "cash", date: "" }])}>
            <Plus className="h-4 w-4" /> Add purchase
          </Button>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Raise (annual)</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={raiseSource}
              onChange={e => setRaiseSource(e.target.value)}
              className="h-8 rounded-lg border border-input bg-card px-2 text-sm text-foreground"
            >
              <option value="">No raise</option>
              {incomeSources.map(src => (
                <option key={src.id} value={src.id}>{src.name} — {formatCurrencyExact(src.amount)}/check</option>
              ))}
            </select>
            {raiseSource && (
              <div className="relative w-32">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">$</span>
                <Input
                  type="number"
                  value={raiseAnnual}
                  onChange={e => setRaiseAnnual(e.target.value)}
                  placeholder="+5,000"
                  className="h-8 pl-7 text-sm"
                />
              </div>
            )}
            {raiseSource && (() => {
              const src = incomeSources.find(x => x.id === raiseSource)
              const annual = Number(raiseAnnual) || 0
              const perYear = src ? recurrenceToMonthlyMultiplier(src) * 12 : 0
              const perCheck = annual !== 0 && perYear > 0 ? annual / perYear : 0
              return (
                <span className="text-xs text-muted-foreground">
                  per year, take-home (negative for a cut)
                  {perCheck !== 0 && <span className="text-foreground font-medium"> ≈ {formatCurrency(perCheck)}/check · {formatCurrency(annual / 12)}/mo</span>}
                </span>
              )
            })()}
          </div>
        </div>

        {hasAnything && (
          <p className="text-xs text-muted-foreground">
            Cash impact: {formatCurrency(totalCash)} today → {" "}
            <span className={cn("font-semibold", cashAfter < 0 ? "text-destructive" : "text-foreground")}>
              {formatCurrencyExact(cashAfter)}
            </span>
            {cashAfter < 0 && " — this plan costs more cash than you have"}
            {scheduledPurchases > 0 && ` · ${formatCurrency(scheduledPurchases)} scheduled for later`}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={activate} disabled={!hasAnything}>
            <FlaskConical className="h-4 w-4" /> {scenario ? "Update scenario" : "Explore everywhere"}
          </Button>
          {scenario && (
            <Button variant="outline" onClick={() => setScenario(null)}>
              Exit scenario
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
