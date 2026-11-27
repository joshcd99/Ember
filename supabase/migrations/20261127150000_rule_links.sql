-- Merchant rules can now link a merchant to a planned bill, income
-- source, or debt payment — not just a spending category — so manually
-- linking "ACH: APPLECARD GSBANK" to the Apple Card once auto-links
-- every future payment.

alter table public.merchant_rules drop constraint merchant_rules_kind_check;
alter table public.merchant_rules add constraint merchant_rules_kind_check
  check (kind in ('spending', 'transfer', 'ignore', 'bill', 'income', 'debt'));

alter table public.merchant_rules add column if not exists bill_id uuid references public.bills(id) on delete cascade;
alter table public.merchant_rules add column if not exists income_source_id uuid references public.income_sources(id) on delete cascade;
alter table public.merchant_rules add column if not exists debt_id uuid references public.debts(id) on delete cascade;
