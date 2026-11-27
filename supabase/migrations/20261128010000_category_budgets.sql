-- Weekly budgets on spending categories (groceries, dining, gas…):
-- planned variable spending that the calendar, cash-flow register, and
-- 50/30/20 fold into projections alongside fixed bills.

alter table public.bill_categories add column if not exists weekly_budget numeric(12, 2);
