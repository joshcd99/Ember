import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/contexts/AuthContext"
import { useAppData } from "@/contexts/DataContext"
import { supabase } from "@/lib/supabase"
import { suggestForTxn, type AccountInfo, type ReviewTxn } from "@/lib/txn-suggest"
import { normalizeMerchant } from "@/lib/recurring-detector"
import { CATEGORY_COLORS } from "@/lib/bill-categories"
import { formatCurrencyExact, formatDate, cn } from "@/lib/utils"
import { CalendarCheck, Check, ChevronLeft, ChevronRight, Inbox, Sparkles, Wand2, X } from "lucide-react"

interface TxnReview {
  sf_txn_id: string
  kind: "bill" | "income" | "debt" | "spending" | "transfer" | "ignore"
  bill_id: string | null
  income_source_id: string | null
  debt_id: string | null
  category: string | null
  auto?: boolean
}

interface RuleRow {
  merchant_key: string
  kind: TxnReview["kind"]
  category: string | null
  bill_id: string | null
  income_source_id: string | null
  debt_id: string | null
}

interface AccountRow extends AccountInfo {
  label: string
}

const toISO = (d: Date) => {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const dd = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${dd}`
}

/**
 * The transaction inbox: every synced bank transaction gets matched to a
 * planned bill / income / debt payment, marked as a transfer, or
 * categorized as spending. Categorizing a merchant teaches a rule that
 * auto-applies to its future transactions, so the inbox keeps shrinking.
 */
export function DailyReview() {
  const { useMockMode, householdId } = useAuth()
  const { bills, incomeSources, debts, billCategories, addBillCategory } = useAppData()

  const [view, setView] = useState<"inbox" | "day">("inbox")
  const [newCatOpen, setNewCatOpen] = useState(false)
  const [newCatName, setNewCatName] = useState("")
  const [day, setDay] = useState(() => toISO(new Date()))
  const [monthTxns, setMonthTxns] = useState<ReviewTxn[]>([])
  const [accounts, setAccounts] = useState<Map<string, AccountRow>>(new Map())
  const [reviews, setReviews] = useState<Map<string, TxnReview>>(new Map())
  const [rules, setRules] = useState<Map<string, RuleRow>>(new Map())
  const [loading, setLoading] = useState(true)
  const [expandedTxn, setExpandedTxn] = useState<string | null>(null)

  const monthKey = day.slice(0, 7)

  useEffect(() => {
    if (useMockMode || !householdId) return
    let cancelled = false
    ;(async () => {
      setLoading(true)
      const monthStart = `${monthKey}-01`
      const end = new Date(monthStart + "T00:00")
      end.setMonth(end.getMonth() + 1)
      const [acctRes, txnRes, revRes, ruleRes] = await Promise.all([
        supabase
          .from("simplefin_accounts")
          .select("id, name, display_name, account_kind, linked_debt_id")
          .eq("household_id", householdId),
        supabase
          .from("simplefin_transactions")
          .select("id, account_id, posted, amount, description")
          .eq("household_id", householdId)
          .eq("pending", false)
          .gte("posted", monthStart)
          .lt("posted", toISO(end))
          .order("posted", { ascending: false })
          .limit(2000),
        supabase
          .from("txn_reviews")
          .select("sf_txn_id, kind, bill_id, income_source_id, debt_id, category, auto")
          .eq("household_id", householdId)
          .limit(5000),
        supabase
          .from("merchant_rules")
          .select("merchant_key, kind, category, bill_id, income_source_id, debt_id")
          .eq("household_id", householdId)
          .limit(2000),
      ])
      if (cancelled) return
      setAccounts(new Map((acctRes.data ?? []).map(a => [a.id, {
        label: a.display_name || a.name,
        kind: a.account_kind,
        linked_debt_id: a.linked_debt_id,
      }])))
      setMonthTxns((txnRes.data ?? []).map(t => ({ ...t, amount: Number(t.amount) })))
      setReviews(new Map(((revRes.data ?? []) as TxnReview[]).map(r => [r.sf_txn_id, r])))
      setRules(new Map(((ruleRes.data ?? []) as RuleRow[]).map(r => [r.merchant_key, r])))
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [useMockMode, householdId, monthKey])

  // Rules never apply silently: a matching rule becomes the row's
  // pre-filled suggestion, awaiting the user's tap (or accept-all)
  const ruleSuggestionFor = (txn: ReviewTxn): { label: string; review: Omit<TxnReview, "sf_txn_id" | "auto"> } | null => {
    const rule = rules.get(normalizeMerchant(txn.description))
    if (!rule) return null
    const label =
      rule.kind === "spending" ? `${rule.category ?? "Spending"} (your rule)`
      : rule.kind === "transfer" ? "Transfer (your rule)"
      : rule.kind === "ignore" ? "Skip (your rule)"
      : rule.kind === "bill" ? `${bills.find(b => b.id === rule.bill_id)?.name ?? "Bill"} (your rule)`
      : rule.kind === "income" ? `${incomeSources.find(s => s.id === rule.income_source_id)?.name ?? "Income"} (your rule)`
      : `Payment: ${debts.find(d => d.id === rule.debt_id)?.name ?? "debt"} (your rule)`
    return {
      label,
      review: {
        kind: rule.kind,
        bill_id: rule.bill_id,
        income_source_id: rule.income_source_id,
        debt_id: rule.debt_id,
        category: rule.category,
      },
    }
  }

  const suggestionFor = (txn: ReviewTxn): { label: string; review: Omit<TxnReview, "sf_txn_id" | "auto"> } | null => {
    const fromRule = ruleSuggestionFor(txn)
    if (fromRule) return fromRule
    const s = suggestForTxn(txn, monthTxns, accounts, bills, incomeSources, debts)
    if (!s) return null
    return {
      label: s.label,
      review: {
        kind: s.kind,
        bill_id: s.kind === "bill" ? s.refId ?? null : null,
        income_source_id: s.kind === "income" ? s.refId ?? null : null,
        debt_id: s.kind === "debt" ? s.refId ?? null : null,
        category: null,
      },
    }
  }

  // Loan accounts' ledgers (interest accrual, fees, the servicer's own
  // bookkeeping) aren't reviewable spending — payments to them are
  // already reviewed on the cash-account side
  const reviewable = (t: ReviewTxn) => accounts.get(t.account_id)?.kind !== "loan"

  const dayTxns = useMemo(
    () => monthTxns
      .filter(t => t.posted === day && reviewable(t))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthTxns, day, accounts]
  )

  // Oldest first: work through the backlog in order
  const inboxTxns = useMemo(
    () => monthTxns
      .filter(t => !reviews.has(t.id) && reviewable(t))
      .sort((a, b) => a.posted.localeCompare(b.posted) || Math.abs(b.amount) - Math.abs(a.amount)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthTxns, reviews, accounts]
  )

  const reviewedToday = dayTxns.filter(t => reviews.has(t.id)).length

  // Month-to-date spending by category, from categorized reviews
  const spendingByCategory = useMemo(() => {
    const sums = new Map<string, number>()
    for (const t of monthTxns) {
      const r = reviews.get(t.id)
      if (r?.kind === "spending" && r.category) {
        sums.set(r.category, (sums.get(r.category) ?? 0) + Math.abs(t.amount))
      }
    }
    return [...sums.entries()].sort((a, b) => b[1] - a[1])
  }, [monthTxns, reviews])

  const assign = async (txn: ReviewTxn, review: Omit<TxnReview, "sf_txn_id" | "auto">) => {
    const row: TxnReview = { sf_txn_id: txn.id, auto: false, ...review }
    setReviews(prev => new Map(prev).set(txn.id, row))
    setExpandedTxn(null)
    const { error } = await supabase
      .from("txn_reviews")
      .upsert({ household_id: householdId!, ...row }, { onConflict: "sf_txn_id" })
    if (error) {
      console.error("DailyReview: save failed", error)
      setReviews(prev => {
        const next = new Map(prev)
        next.delete(txn.id)
        return next
      })
      return
    }
    // Teach the rule: this merchant gets this treatment from now on —
    // a category, or a link to a planned bill / income / debt payment
    const key = normalizeMerchant(txn.description)
    if (key) {
      const rule: RuleRow = {
        merchant_key: key,
        kind: review.kind,
        category: review.category,
        bill_id: review.bill_id,
        income_source_id: review.income_source_id,
        debt_id: review.debt_id,
      }
      setRules(prev => new Map(prev).set(key, rule))
      const { error: ruleErr } = await supabase
        .from("merchant_rules")
        .upsert({ household_id: householdId!, ...rule }, { onConflict: "household_id,merchant_key" })
      if (ruleErr) console.error("DailyReview: rule save failed", ruleErr)
    }
  }

  const clear = async (txn: ReviewTxn) => {
    const prev = reviews.get(txn.id)
    setReviews(m => {
      const next = new Map(m)
      next.delete(txn.id)
      return next
    })
    // Undoing a review retires the matching rule (auto or not) — otherwise
    // the rule would immediately re-apply and undo would look broken
    if (prev) {
      const key = normalizeMerchant(txn.description)
      const rule = key ? rules.get(key) : undefined
      if (key && rule && rule.kind === prev.kind && rule.category === prev.category
          && rule.bill_id === (prev.bill_id ?? null)
          && rule.income_source_id === (prev.income_source_id ?? null)
          && rule.debt_id === (prev.debt_id ?? null)) {
        setRules(m => {
          const next = new Map(m)
          next.delete(key)
          return next
        })
        await supabase.from("merchant_rules").delete()
          .eq("household_id", householdId!).eq("merchant_key", key)
      }
    }
    const { error } = await supabase.from("txn_reviews").delete().eq("sf_txn_id", txn.id)
    if (error && prev) {
      console.error("DailyReview: clear failed", error)
      setReviews(m => new Map(m).set(txn.id, prev))
    }
  }

  const acceptAllSuggestions = async () => {
    const rows: TxnReview[] = []
    for (const txn of inboxTxns) {
      const s = suggestionFor(txn)
      if (!s) continue
      rows.push({ sf_txn_id: txn.id, auto: false, ...s.review })
    }
    if (rows.length === 0) return
    setReviews(prev => {
      const next = new Map(prev)
      for (const r of rows) next.set(r.sf_txn_id, r)
      return next
    })
    const { error } = await supabase
      .from("txn_reviews")
      .upsert(rows.map(r => ({ household_id: householdId!, ...r })), { onConflict: "sf_txn_id" })
    if (error) console.error("DailyReview: accept-all failed", error)
  }

  const createCategoryAndAssign = async (txn: ReviewTxn) => {
    const name = newCatName.trim()
    if (!name) return
    const existing = billCategories.find(c => c.name.toLowerCase() === name.toLowerCase())
    if (!existing) {
      const usedColors = new Set(billCategories.map(c => c.color))
      const color = CATEGORY_COLORS.find(c => !usedColors.has(c)) ?? CATEGORY_COLORS[0]
      try {
        await addBillCategory({ name, color, is_default: false, classification: null })
      } catch (e) {
        console.error("DailyReview: category create failed", e)
        return
      }
    }
    setNewCatOpen(false)
    setNewCatName("")
    await assign(txn, {
      kind: "spending",
      bill_id: null,
      income_source_id: null,
      debt_id: null,
      category: existing?.name ?? name,
    })
  }

  const reviewLabel = (r: TxnReview): { label: string; color?: string } => {
    switch (r.kind) {
      case "bill": return { label: bills.find(b => b.id === r.bill_id)?.name ?? "Bill", color: "#5F9EA0" }
      case "income": return { label: incomeSources.find(s => s.id === r.income_source_id)?.name ?? "Income", color: "#6AAF7D" }
      case "debt": return { label: `Payment: ${debts.find(d => d.id === r.debt_id)?.name ?? "debt"}`, color: "#5F9EA0" }
      case "transfer": return { label: "Transfer", color: "#a8a29e" }
      case "ignore": return { label: "Skipped", color: "#a8a29e" }
      case "spending": {
        const cat = billCategories.find(c => c.name === r.category)
        return { label: r.category ?? "Spending", color: cat?.color ?? "#D4A844" }
      }
    }
  }

  const shiftDay = (delta: number) => {
    const d = new Date(day + "T00:00")
    d.setDate(d.getDate() + delta)
    setDay(toISO(d))
  }

  if (useMockMode) return null

  const isToday = day === toISO(new Date())
  const suggestedCount = inboxTxns.filter(t => suggestionFor(t)).length

  const renderTxnRow = (txn: ReviewTxn, showDate: boolean) => {
    const review = reviews.get(txn.id)
    const account = accounts.get(txn.account_id)
    const suggestion = review ? null : suggestionFor(txn)
    const expanded = expandedTxn === txn.id

    return (
      <div key={txn.id} className="rounded-lg border border-border p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{txn.description || "(no description)"}</p>
            <p className="text-[11px] text-muted-foreground truncate">
              {showDate && <>{formatDate(txn.posted)} · </>}{account?.label}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={cn("text-sm font-semibold tabular-nums", txn.amount > 0 ? "text-success" : "")}>
              {txn.amount > 0 ? "+" : "−"}{formatCurrencyExact(Math.abs(txn.amount))}
            </span>
            {review && (
              <button type="button" onClick={() => clear(txn)} title="Undo" className="text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {review ? (
          (() => {
            const { label, color } = reviewLabel(review)
            return (
              <div className="flex items-center gap-1.5 text-xs">
                <Check className="h-3.5 w-3.5 text-success" />
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                <span className="text-muted-foreground">{label}</span>
                {review.auto && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground/70">
                    <Wand2 className="h-2.5 w-2.5" /> auto
                  </span>
                )}
              </div>
            )
          })()
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {suggestion && (
              <button
                type="button"
                onClick={() => assign(txn, suggestion.review)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25 transition-colors"
              >
                <Sparkles className="h-3 w-3" /> {suggestion.label}
              </button>
            )}
            {!expanded ? (
              <button
                type="button"
                onClick={() => { setExpandedTxn(txn.id); setNewCatOpen(false); setNewCatName("") }}
                className="px-2.5 py-1 rounded-full text-xs border border-border text-muted-foreground hover:border-primary/50 transition-colors"
              >
                Categorize…
              </button>
            ) : (
              <>
                <select
                  value=""
                  onChange={e => {
                    const [kind, id] = e.target.value.split("|")
                    if (!id) return
                    assign(txn, {
                      kind: kind as TxnReview["kind"],
                      bill_id: kind === "bill" ? id : null,
                      income_source_id: kind === "income" ? id : null,
                      debt_id: kind === "debt" ? id : null,
                      category: null,
                    })
                  }}
                  className="h-7 rounded-full border border-border bg-card px-2 text-[11px] text-muted-foreground"
                >
                  <option value="">Link to planned…</option>
                  {bills.length > 0 && (
                    <optgroup label="Expenses">
                      {bills.map(b => (
                        <option key={b.id} value={`bill|${b.id}`}>
                          {b.name} — {formatCurrencyExact(b.amount)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {debts.length > 0 && (
                    <optgroup label="Debt payments">
                      {[...debts].sort((a, b) => a.name.localeCompare(b.name)).map(d => (
                        <option key={d.id} value={`debt|${d.id}`}>
                          {d.name} — {formatCurrencyExact(d.actual_payment ?? d.minimum_payment)}/mo
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {incomeSources.length > 0 && (
                    <optgroup label="Income">
                      {incomeSources.map(s => (
                        <option key={s.id} value={`income|${s.id}`}>
                          {s.name} — {formatCurrencyExact(s.amount)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => assign(txn, { kind: "transfer", bill_id: null, income_source_id: null, debt_id: null, category: null })}
                  className="px-2 py-1 rounded-full text-[11px] border border-border text-muted-foreground hover:border-primary/50 transition-colors"
                >
                  Transfer
                </button>
                <button
                  type="button"
                  onClick={() => assign(txn, { kind: "ignore", bill_id: null, income_source_id: null, debt_id: null, category: null })}
                  className="px-2 py-1 rounded-full text-[11px] border border-border text-muted-foreground hover:border-primary/50 transition-colors"
                >
                  Skip
                </button>
                {(() => {
                  // Chips grouped by category group, ungrouped last
                  const byGroup = new Map<string, typeof billCategories>()
                  for (const c of billCategories) {
                    const g = c.group_name?.trim() || "Other"
                    const list = byGroup.get(g) ?? []
                    list.push(c)
                    byGroup.set(g, list)
                  }
                  const groups = [...byGroup.entries()].sort((a, b) =>
                    (a[0] === "Other" ? 1 : 0) - (b[0] === "Other" ? 1 : 0) || a[0].localeCompare(b[0]))
                  return (
                    <div className="w-full space-y-1">
                      {groups.map(([group, cats]) => (
                        <div key={group} className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] uppercase tracking-wide text-muted-foreground/60 min-w-[88px]">{group}</span>
                          {[...cats].sort((a, b) => a.name.localeCompare(b.name)).map(cat => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => assign(txn, { kind: "spending", bill_id: null, income_source_id: null, debt_id: null, category: cat.name })}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] border border-border text-muted-foreground hover:border-primary/50 transition-colors"
                            >
                              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
                              {cat.name}
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  )
                })()}
                {newCatOpen ? (
                  <span className="inline-flex items-center gap-1">
                    <input
                      autoFocus
                      value={newCatName}
                      onChange={e => setNewCatName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === "Enter") createCategoryAndAssign(txn)
                        if (e.key === "Escape") { setNewCatOpen(false); setNewCatName("") }
                      }}
                      placeholder="New category"
                      className="h-6 w-28 rounded-lg border border-input bg-card px-2 text-[11px] text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() => createCategoryAndAssign(txn)}
                      className="px-2 py-1 rounded-full text-[11px] border border-primary/30 bg-primary/15 text-primary hover:bg-primary/25 transition-colors"
                    >
                      Add
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setNewCatOpen(true)}
                    className="px-2 py-1 rounded-full text-[11px] border border-dashed border-border text-muted-foreground hover:border-primary/50 transition-colors"
                  >
                    + New
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarCheck className="h-5 w-5 text-muted-foreground" />
            Daily Review
          </CardTitle>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setView("inbox")}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors",
                view === "inbox"
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:border-primary/50"
              )}
            >
              <Inbox className="h-3 w-3" /> To review{!loading && ` (${inboxTxns.length})`}
            </button>
            <button
              type="button"
              onClick={() => setView("day")}
              className={cn(
                "px-2.5 py-1 rounded-full text-xs border transition-colors",
                view === "day"
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:border-primary/50"
              )}
            >
              By day
            </button>
          </div>
        </div>

        {view === "day" && (
          <div className="flex items-center gap-1 pt-1">
            <Button variant="outline" size="sm" className="h-8 w-8 p-0" onClick={() => shiftDay(-1)}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <input
              type="date"
              value={day}
              onChange={e => e.target.value && setDay(e.target.value)}
              className="h-8 rounded-lg border border-input bg-card px-2 text-sm text-foreground"
            />
            <Button variant="outline" size="sm" className="h-8 w-8 p-0" onClick={() => shiftDay(1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
            {!isToday && (
              <Button variant="outline" size="sm" className="h-8" onClick={() => setDay(toISO(new Date()))}>
                Today
              </Button>
            )}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          {view === "day"
            ? dayTxns.length === 0
              ? `No bank activity on ${formatDate(day)}.`
              : `${reviewedToday} of ${dayTxns.length} reviewed on ${formatDate(day)}`
            : inboxTxns.length === 0 && !loading
              ? "Every transaction this month is sorted. Eyes on every dollar."
              : `${inboxTxns.length} transactions need a decision this month`}
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {loading && <p className="text-sm text-muted-foreground animate-pulse">Loading bank activity…</p>}

        {!loading && view === "inbox" && (
          <>
            {suggestedCount > 1 && (
              <Button variant="outline" size="sm" className="w-full" onClick={acceptAllSuggestions}>
                <Sparkles className="h-4 w-4" /> Accept all {suggestedCount} suggestions
              </Button>
            )}
            {inboxTxns.map(txn => renderTxnRow(txn, true))}
            {inboxTxns.length === 0 && (
              <p className="text-sm text-success flex items-center gap-1.5">
                <Check className="h-4 w-4" /> Inbox zero — everything this month is sorted.
              </p>
            )}
          </>
        )}

        {!loading && view === "day" && (
          <>
            {dayTxns.map(txn => renderTxnRow(txn, false))}
            {dayTxns.length > 0 && reviewedToday === dayTxns.length && (
              <p className="text-sm text-success flex items-center gap-1.5">
                <Check className="h-4 w-4" /> All of {formatDate(day)} reviewed. Nice.
              </p>
            )}
          </>
        )}

        {spendingByCategory.length > 0 && (
          <div className="pt-3 border-t border-border">
            <p className="text-xs font-medium text-muted-foreground mb-2">Spending so far this month</p>
            <div className="flex flex-wrap gap-2">
              {spendingByCategory.map(([name, total]) => {
                const cat = billCategories.find(c => c.name === name)
                return (
                  <span key={name} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-muted">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cat?.color ?? "#D4A844" }} />
                    {name}
                    <span className="font-semibold">{formatCurrencyExact(total)}</span>
                  </span>
                )
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
