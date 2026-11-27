-- Split reviews: one bank transaction covering several things (e.g. one
-- $400 transfer paying the KCCU card minimum and the KCCU loan) carries
-- its parts in `splits`: [{kind, category, bill_id, income_source_id,
-- debt_id, amount}, ...] summing to the transaction amount.

alter table public.txn_reviews drop constraint txn_reviews_kind_check;
alter table public.txn_reviews add constraint txn_reviews_kind_check
  check (kind in ('bill', 'income', 'debt', 'spending', 'transfer', 'ignore', 'split'));

alter table public.txn_reviews add column if not exists splits jsonb;
