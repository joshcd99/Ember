import { useEffect, useState } from "react"
import { useAuth } from "@/contexts/AuthContext"
import { supabase } from "@/lib/supabase"
import type { FeedTxn } from "@/lib/reconcile"

/**
 * Recent bank activity on cash accounts (since 14 days before the start
 * of the current month), for reconciling scheduled income and bills that
 * already hit the account — shared by the cash-flow register and the
 * calendar.
 */
export function useBankFeed(): FeedTxn[] {
  const { useMockMode, householdId } = useAuth()
  const [feed, setFeed] = useState<FeedTxn[]>([])

  useEffect(() => {
    if (useMockMode || !householdId) return
    let cancelled = false
    ;(async () => {
      const { data: accts } = await supabase
        .from("simplefin_accounts")
        .select("id, account_kind, linked_savings_account_id")
        .eq("household_id", householdId)
      const cashIds = (accts ?? [])
        .filter(a => a.linked_savings_account_id || a.account_kind === "checking" || a.account_kind === "savings")
        .map(a => a.id)
      if (cashIds.length === 0) return
      const since = new Date()
      since.setDate(1)
      since.setDate(since.getDate() - 14)
      const { data: txns } = await supabase
        .from("simplefin_transactions")
        .select("account_id, posted, amount, description")
        .in("account_id", cashIds)
        .eq("pending", false)
        .gte("posted", since.toISOString().slice(0, 10))
        .order("posted", { ascending: false })
        .limit(1000)
      if (!cancelled) setFeed((txns ?? []).map(t => ({ ...t, amount: Number(t.amount) })))
    })()
    return () => { cancelled = true }
  }, [useMockMode, householdId])

  return feed
}
