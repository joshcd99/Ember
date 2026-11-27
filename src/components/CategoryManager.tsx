import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAppData } from "@/contexts/DataContext"
import { CATEGORY_COLORS } from "@/lib/bill-categories"
import { cn } from "@/lib/utils"
import type { BillCategory } from "@/types/database"
import { Pencil, Plus, Tags } from "lucide-react"

const UNGROUPED = "No group"

/**
 * Category taxonomy management: groups (parents) and the subcategories
 * inside them. Renames cascade through bills, transaction reviews, and
 * merchant rules in the data layer.
 */
export function CategoryManager() {
  const { billCategories, groupBudgets, addBillCategory, updateBillCategory, renameBillCategory, renameCategoryGroup, setGroupBudget } = useAppData()

  const [renamingGroup, setRenamingGroup] = useState<string | null>(null)
  const [renamingCat, setRenamingCat] = useState<string | null>(null)
  const [draft, setDraft] = useState("")
  const [addingSubTo, setAddingSubTo] = useState<string | null>(null)
  const [addingGroup, setAddingGroup] = useState(false)
  const [busy, setBusy] = useState(false)

  const nameTaken = (name: string) =>
    billCategories.some(c => c.name.toLowerCase() === name.toLowerCase())

  const nextColor = () => {
    const used = new Set(billCategories.map(c => c.color))
    return CATEGORY_COLORS.find(c => !used.has(c)) ?? CATEGORY_COLORS[billCategories.length % CATEGORY_COLORS.length]
  }

  const groups = (() => {
    const byGroup = new Map<string, BillCategory[]>()
    for (const c of billCategories) {
      const g = c.group_name?.trim() || UNGROUPED
      const list = byGroup.get(g) ?? []
      list.push(c)
      byGroup.set(g, list)
    }
    return [...byGroup.entries()].sort((a, b) =>
      (a[0] === UNGROUPED ? 1 : 0) - (b[0] === UNGROUPED ? 1 : 0) || a[0].localeCompare(b[0]))
  })()

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      console.error("CategoryManager:", e)
    } finally {
      setBusy(false)
    }
  }

  const commitGroupRename = (oldGroup: string) => {
    const name = draft.trim()
    setRenamingGroup(null)
    if (!name || name === oldGroup) return
    run(() => renameCategoryGroup(oldGroup, name))
  }

  const commitCatRename = (cat: BillCategory) => {
    const name = draft.trim()
    setRenamingCat(null)
    if (!name || name === cat.name || nameTaken(name)) return
    run(() => renameBillCategory(cat.id, cat.name, name))
  }

  const commitAddSub = (group: string) => {
    const name = draft.trim()
    setAddingSubTo(null)
    if (!name || nameTaken(name)) return
    run(() => addBillCategory({
      name,
      color: nextColor(),
      is_default: false,
      classification: null,
      group_name: group === UNGROUPED ? null : group,
    }))
  }

  const commitAddGroup = () => {
    const name = draft.trim()
    setAddingGroup(false)
    if (!name || nameTaken(name)) return
    // A group exists through its subcategories; start it with a
    // same-named one (the "Entertainment > Entertainment" pattern)
    run(() => addBillCategory({
      name,
      color: nextColor(),
      is_default: false,
      classification: null,
      group_name: name,
    }))
  }

  const inlineInput = (onCommit: () => void, placeholder: string) => (
    <Input
      autoFocus
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={onCommit}
      onKeyDown={e => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur()
        if (e.key === "Escape") {
          setDraft("")
          setRenamingGroup(null)
          setRenamingCat(null)
          setAddingSubTo(null)
          setAddingGroup(false)
        }
      }}
      placeholder={placeholder}
      className="h-7 text-sm max-w-[220px]"
    />
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Tags className="h-5 w-5 text-muted-foreground" />
          Categories
        </CardTitle>
        <CardDescription>
          Groups and their subcategories, used for expenses and transaction
          review. Renames carry through everything already categorized.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {groups.map(([group, cats]) => (
          <div key={group} className="space-y-1.5">
            <div className="flex items-center gap-2">
              {renamingGroup === group ? (
                inlineInput(() => commitGroupRename(group), "Group name")
              ) : (
                <>
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</span>
                  {group !== UNGROUPED && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => { setDraft(group); setRenamingGroup(group); setRenamingCat(null); setAddingSubTo(null); setAddingGroup(false) }}
                      className="text-muted-foreground/60 hover:text-foreground transition-colors"
                      title="Rename group"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </>
              )}
              <div className="flex-1 border-t border-border" />
              {group !== UNGROUPED && (() => {
                const gb = groupBudgets.find(g => g.group_name === group)?.weekly_budget ?? null
                return (
                  <div className="relative w-24" title="Weekly budget for the whole group — governs the group; subcategory budgets are breakdown only">
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-[11px]">$</span>
                    <input
                      type="number"
                      key={`${group}-${gb ?? ""}`}
                      defaultValue={gb ?? ""}
                      placeholder="group /wk"
                      onBlur={e => {
                        const v = Number(e.target.value)
                        const next = v > 0 ? v : null
                        if (next !== gb) {
                          setGroupBudget(group, next).catch(err => console.error("CategoryManager: group budget", err))
                        }
                      }}
                      className="h-6 w-full rounded-lg border border-input bg-card pl-5 pr-1 text-[11px] text-foreground"
                    />
                  </div>
                )
              })()}
              {addingSubTo === group ? (
                inlineInput(() => commitAddSub(group), "New subcategory")
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => { setDraft(""); setAddingSubTo(group); setRenamingGroup(null); setRenamingCat(null); setAddingGroup(false) }}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors inline-flex items-center gap-0.5"
                >
                  <Plus className="h-3 w-3" /> subcategory
                </button>
              )}
            </div>
            <div className="space-y-1">
              {[...cats].sort((a, b) => a.name.localeCompare(b.name)).map(cat => (
                <div key={cat.id} className="flex items-center justify-between gap-2 pl-1">
                  {renamingCat === cat.id ? (
                    inlineInput(() => commitCatRename(cat), "Category name")
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => { setDraft(cat.name); setRenamingCat(cat.id); setRenamingGroup(null); setAddingSubTo(null); setAddingGroup(false) }}
                      className="group flex items-center gap-1.5 text-sm text-left min-w-0"
                      title="Rename"
                    >
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                      <span className="truncate">{cat.name}</span>
                      <Pencil className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </button>
                  )}
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="relative w-20" title="Weekly budget for this category">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-[11px]">$</span>
                      <input
                        type="number"
                        key={`${cat.id}-${cat.weekly_budget ?? ""}`}
                        defaultValue={cat.weekly_budget ?? ""}
                        placeholder="/wk"
                        onBlur={e => {
                          const v = Number(e.target.value)
                          const next = v > 0 ? v : null
                          if (next !== (cat.weekly_budget ?? null)) {
                            updateBillCategory(cat.id, { weekly_budget: next })
                          }
                        }}
                        className="h-6 w-full rounded-lg border border-input bg-card pl-5 pr-1 text-[11px] text-foreground"
                      />
                    </div>
                    {(["need", "want"] as const).map(cls => (
                      <button
                        key={cls}
                        type="button"
                        disabled={busy}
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
            </div>
          </div>
        ))}

        {addingGroup ? (
          inlineInput(commitAddGroup, "New group name")
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => { setDraft(""); setAddingGroup(true); setRenamingGroup(null); setRenamingCat(null); setAddingSubTo(null) }}
          >
            <Plus className="h-4 w-4" /> New group
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
