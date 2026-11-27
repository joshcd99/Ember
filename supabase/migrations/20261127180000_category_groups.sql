-- Two-level categories: subcategories carry a group_name (e.g. Food >
-- Groceries / Takeout / Dining Out) for grouped pickers and roll-up
-- reporting. Flat categories keep working (null group).

alter table public.bill_categories add column if not exists group_name text;
