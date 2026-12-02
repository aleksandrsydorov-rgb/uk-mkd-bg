-- After ownership transfer is confirmed, mark the Book card for post-transfer review.
-- Keeps book_card_approved_at (one-time formal approval); only sets book_review_required
-- so staff must clear review / re-check the card. 467 had stopped setting this flag.

begin;

create or replace function public.property_book_mark_review_after_transfer()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if tg_op = 'UPDATE'
     and new.status = 'утверждена'
     and old.status is distinct from 'утверждена'
  then
    update public.properties as p
       set book_review_required = true
     where p.id = new.property_id;

    perform public.log_property_change(
      new.property_id, 'book_ui', 'book', 'update',
      jsonb_build_object(
        'kind', 'transfer_approved_book_review_required',
        'transfer_id', new.id,
        'book_card_approved', public.property_book_card_is_approved(new.property_id),
        'book_review_required', true
      ),
      'ownership_transfer_approved_book_review_required'
    );
  end if;
  return new;
end;
$fn$;

comment on function public.property_book_mark_review_after_transfer() is
  'On owner_transfers → утверждена: set properties.book_review_required without clearing book_card_approved_at.';

-- Catch-up for transfers approved while 467 suppressed the review flag (recent only).
update public.properties as p
   set book_review_required = true
 where coalesce(p.book_review_required, false) = false
   and exists (
     select 1
       from public.owner_transfers as t
      where t.property_id = p.id
        and t.status = 'утверждена'
        and coalesce(t.decided_at, t.created_at) >= (timezone('utc', now()) - interval '14 days')
   );

commit;
