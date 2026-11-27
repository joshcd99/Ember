-- Merchant rules: the review flow learns "this merchant = this category"
-- and auto-applies it to future transactions. Plus needs/wants
-- classification on categories for the 50/30/20 view.

create table public.merchant_rules (
  id uuid default uuid_generate_v4() primary key,
  household_id uuid references public.households(id) on delete cascade not null,
  merchant_key text not null,
  kind text not null check (kind in ('spending', 'transfer', 'ignore')),
  category text,
  created_at timestamptz not null default now(),
  unique (household_id, merchant_key)
);

alter table public.merchant_rules enable row level security;

create policy "Household members can view merchant_rules"
  on public.merchant_rules for select using (household_id in (select user_household_ids()));
create policy "Household members can insert merchant_rules"
  on public.merchant_rules for insert with check (household_id in (select user_household_ids()));
create policy "Household members can update merchant_rules"
  on public.merchant_rules for update using (household_id in (select user_household_ids()));
create policy "Household members can delete merchant_rules"
  on public.merchant_rules for delete using (household_id in (select user_household_ids()));

-- Reviews applied by a rule are flagged so undoing one can retire the rule
alter table public.txn_reviews add column if not exists auto boolean not null default false;

-- Needs vs wants, for the 50/30/20 breakdown
alter table public.bill_categories
  add column if not exists classification text check (classification in ('need', 'want'));

update public.bill_categories set classification = 'need'
  where classification is null
    and name in ('Housing', 'Utilities', 'Insurance', 'Food', 'Transport', 'Health', 'Debt');
update public.bill_categories set classification = 'want'
  where classification is null
    and name in ('Subscriptions', 'Personal');
