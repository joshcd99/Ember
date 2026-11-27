-- Weekly budgets at the category-group level (e.g. "Food" as a whole).
-- A group budget governs its group; subcategory budgets under it are
-- optional breakdown/tracking, not additive.

create table public.category_group_budgets (
  id uuid default uuid_generate_v4() primary key,
  household_id uuid references public.households(id) on delete cascade not null,
  group_name text not null,
  weekly_budget numeric(12, 2) not null,
  created_at timestamptz not null default now(),
  unique (household_id, group_name)
);

alter table public.category_group_budgets enable row level security;

create policy "Household members can view category_group_budgets"
  on public.category_group_budgets for select using (household_id in (select user_household_ids()));
create policy "Household members can insert category_group_budgets"
  on public.category_group_budgets for insert with check (household_id in (select user_household_ids()));
create policy "Household members can update category_group_budgets"
  on public.category_group_budgets for update using (household_id in (select user_household_ids()));
create policy "Household members can delete category_group_budgets"
  on public.category_group_budgets for delete using (household_id in (select user_household_ids()));
