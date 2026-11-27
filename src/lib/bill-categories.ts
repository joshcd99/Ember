export const CATEGORY_COLORS = [
  "#C2785C", // terracotta
  "#C49A3C", // amber
  "#CD6B6B", // coral
  "#D4926B", // peach
  "#7DA47D", // sage
  "#5C9E9E", // teal
  "#6B8599", // slate
  "#5B79A8", // cobalt
  "#8B7EB8", // lavender
  "#C46B8A", // rose
  "#5CB8A5", // mint
  "#B8993E", // gold
  "#8C8578", // warm gray
  "#B5A68C", // sand
  "#5C5C5C", // charcoal
  "#6366A8", // indigo
] as const

export const DEFAULT_BILL_CATEGORIES: { name: string; color: string; classification: "need" | "want" | null }[] = [
  { name: "Housing", color: "#5B79A8", classification: "need" },
  { name: "Utilities", color: "#C49A3C", classification: "need" },
  { name: "Insurance", color: "#6B8599", classification: "need" },
  { name: "Subscriptions", color: "#8B7EB8", classification: "want" },
  { name: "Food", color: "#7DA47D", classification: "need" },
  { name: "Transport", color: "#5C9E9E", classification: "need" },
  { name: "Health", color: "#CD6B6B", classification: "need" },
  { name: "Personal", color: "#C46B8A", classification: "want" },
  { name: "Debt", color: "#C2785C", classification: "need" },
  { name: "Other", color: "#8C8578", classification: null },
]
