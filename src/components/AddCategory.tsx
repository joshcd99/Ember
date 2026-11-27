import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useAppData } from "@/contexts/DataContext"
import { CATEGORY_COLORS } from "@/lib/bill-categories"
import { Plus, X } from "lucide-react"

const NEW_GROUP = "__new__"

/**
 * Inline category creation, usable anywhere categories are picked
 * (review chips, bill modal, 50/30/20 sorter). Renaming and the full
 * taxonomy view live in Settings.
 */
export function AddCategory({ onCreated }: { onCreated?: (name: string) => void | Promise<void> }) {
  const { billCategories, addBillCategory } = useAppData()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [group, setGroup] = useState("")
  const [newGroup, setNewGroup] = useState("")
  const [busy, setBusy] = useState(false)

  const groups = [...new Set(billCategories.map(c => c.group_name?.trim()).filter((g): g is string => !!g))].sort()

  const reset = () => {
    setOpen(false)
    setName("")
    setGroup("")
    setNewGroup("")
  }

  const submit = async () => {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    if (billCategories.some(c => c.name.toLowerCase() === trimmed.toLowerCase())) return
    const groupName = group === NEW_GROUP ? (newGroup.trim() || null) : (group || null)
    const used = new Set(billCategories.map(c => c.color))
    const color = CATEGORY_COLORS.find(c => !used.has(c)) ?? CATEGORY_COLORS[billCategories.length % CATEGORY_COLORS.length]
    setBusy(true)
    try {
      await addBillCategory({ name: trimmed, color, is_default: false, classification: null, group_name: groupName })
      reset()
      await onCreated?.(trimmed)
    } catch (e) {
      console.error("AddCategory:", e)
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] border border-dashed border-border text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
      >
        <Plus className="h-3 w-3" /> New category
      </button>
    )
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Input
        autoFocus
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") submit()
          if (e.key === "Escape") reset()
        }}
        placeholder="Name"
        className="h-7 w-28 text-xs"
      />
      <select
        value={group}
        onChange={e => setGroup(e.target.value)}
        className="h-7 rounded-lg border border-input bg-card px-1.5 text-xs text-foreground"
      >
        <option value="">No group</option>
        {groups.map(g => <option key={g} value={g}>{g}</option>)}
        <option value={NEW_GROUP}>+ New group…</option>
      </select>
      {group === NEW_GROUP && (
        <Input
          value={newGroup}
          onChange={e => setNewGroup(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") submit() }}
          placeholder="Group name"
          className="h-7 w-28 text-xs"
        />
      )}
      <Button size="sm" className="h-7 text-xs" onClick={submit} disabled={busy || !name.trim()}>
        {busy ? "…" : "Add"}
      </Button>
      <Button size="sm" variant="outline" className="h-7 w-7 p-0" onClick={reset} disabled={busy}>
        <X className="h-3 w-3" />
      </Button>
    </span>
  )
}
