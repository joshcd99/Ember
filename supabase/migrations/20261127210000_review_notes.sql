-- Free-text label on a reviewed transaction ("Paramount+", "split with
-- Sam"), for tracking what a processor descriptor actually was.

alter table public.txn_reviews add column if not exists note text;
