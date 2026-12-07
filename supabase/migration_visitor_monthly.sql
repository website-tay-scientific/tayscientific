-- WEBSITE VISITORS, part 3: monthly email report, then the month's records are deleted (saves space).
-- Run AFTER files 9 and 10 (supabase-new-project-9/10), in Supabase -> SQL Editor. Safe to run again.
--
-- How it works:
--  * Supabase keeps visitor records for the CURRENT month only.
--  * When a month ends, the website emails that month's report (src/lib/visitorReport.ts), saves a few totals of it
--    (one tiny row per month, used for "compared with last month" in the next report), then DELETES all visitor
--    records of that month and older.
--  * If the email fails, nothing is deleted; it tries again later.

-- Not used any more (from an earlier version of this file)
drop function if exists archive_visitor_days(date);
drop table if exists visitor_daily;

-- One tiny row per month: whether its report was emailed, and its totals
create table if not exists visitor_reports (
  month      date primary key,           -- first day of the month
  claimed_at timestamptz not null default now(),
  sent_at    timestamptz,
  sent_to    text
);
alter table visitor_reports add column if not exists summary jsonb;
alter table visitor_reports enable row level security;
revoke all on visitor_reports from anon, authenticated;
grant all on visitor_reports to service_role;

-- Only one server may send a month's report. Returns true if this caller should send it.
-- (A claim that did not finish within 15 minutes, e.g. the email failed, can be taken again.)
create or replace function claim_visitor_report(p_month date)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  got int;
begin
  insert into visitor_reports (month) values (date_trunc('month', p_month)::date)
  on conflict (month) do update set claimed_at = now()
    where visitor_reports.sent_at is null and visitor_reports.claimed_at < now() - interval '15 minutes';
  get diagnostics got = row_count;
  return got > 0;
end $$;
revoke all on function claim_visitor_report(date) from public, anon, authenticated;
grant execute on function claim_visitor_report(date) to service_role;

drop function if exists finish_visitor_report(date, boolean, text);
create or replace function finish_visitor_report(p_month date, p_sent boolean, p_to text, p_summary jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_sent then
    update visitor_reports set sent_at = now(), sent_to = left(p_to, 500), summary = p_summary
     where month = date_trunc('month', p_month)::date;
  else
    delete from visitor_reports where month = date_trunc('month', p_month)::date and sent_at is null;  -- try again later
  end if;
end $$;
revoke all on function finish_visitor_report(date, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function finish_visitor_report(date, boolean, text, jsonb) to service_role;

-- Delete the visitor records of a month (and anything older) - only after that month's report was emailed.
create or replace function clear_visitor_month(p_month date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  upto date := (date_trunc('month', p_month) + interval '1 month')::date;
  pv int; ev int;
begin
  if not exists (select 1 from visitor_reports where month = date_trunc('month', p_month)::date and sent_at is not null) then
    raise exception 'The report for this month was not sent yet';
  end if;
  if upto > date_trunc('month', (now() at time zone 'Asia/Kuala_Lumpur'))::date then
    raise exception 'Cannot delete the current month';
  end if;
  delete from page_views where day < upto;   get diagnostics pv = row_count;
  delete from visit_events where day < upto; get diagnostics ev = row_count;
  return jsonb_build_object('page_views', pv, 'actions', ev);
end $$;
revoke all on function clear_visitor_month(date) from public, anon, authenticated;
grant execute on function clear_visitor_month(date) to service_role;

-- Totals for a period: admins, and the website server (service role) for the monthly email.
create or replace function visitor_stats(p_from date, p_to date, p_group text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Admins only';
  end if;
  with v as (
    select * from page_views where day between p_from and p_to
  ), buckets as (
    select case p_group
             when 'hour'  then extract(hour from viewed_at at time zone 'Asia/Kuala_Lumpur')::int
             when 'month' then extract(month from day)::int
             else (day - p_from)::int end as b,
           visitor, day
      from v
  )
  select jsonb_build_object(
    'views',    (select count(*) from v),
    'visitors', (select count(distinct (day, visitor)) from v),
    'series',   coalesce((select jsonb_agg(jsonb_build_object('b', b, 'views', n, 'visitors', u) order by b)
                            from (select b, count(*) n, count(distinct (day, visitor)) u from buckets group by b) s), '[]'::jsonb),
    'pages',    coalesce((select jsonb_agg(jsonb_build_object('path', path, 'views', n) order by n desc)
                            from (select path, count(*) n from v group by path order by n desc limit 10) s), '[]'::jsonb),
    'sources',  coalesce((select jsonb_agg(jsonb_build_object('source', source, 'n', n) order by n desc)
                            from (select source, count(*) n from v where source is not null group by source) s), '[]'::jsonb),
    'devices',  coalesce((select jsonb_agg(jsonb_build_object('device', device, 'n', n) order by n desc)
                            from (select device, count(distinct (day, visitor)) n from v group by device) s), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function visitor_stats(date, date, text) from public, anon;
grant execute on function visitor_stats(date, date, text) to authenticated, service_role;

create or replace function visitor_actions(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not (is_admin() or coalesce(auth.role(), '') = 'service_role') then raise exception 'Admins only'; end if;
  with e as (select * from visit_events where day between p_from and p_to)
  select jsonb_build_object(
    'counts',   coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from e group by kind) s), '{}'::jsonb),
    'cart',     coalesce((select jsonb_agg(jsonb_build_object('slug', label, 'n', n) order by n desc)
                            from (select label, count(*) n from e where kind = 'add_to_cart' and label is not null group by label order by n desc limit 10) s), '[]'::jsonb),
    'searches', coalesce((select jsonb_agg(jsonb_build_object('q', label, 'n', n) order by n desc)
                            from (select label, count(*) n from e where kind = 'search' and label is not null group by label order by n desc limit 15) s), '[]'::jsonb),
    -- visitors who added to the quote cart, and how many of them sent a quotation the same day
    'cart_visitors', (select count(distinct (day, visitor)) from e where kind = 'add_to_cart'),
    'cart_then_sent', (select count(distinct (day, visitor)) from e a where kind = 'add_to_cart'
                         and exists (select 1 from e b where b.visitor = a.visitor and b.day = a.day and b.kind = 'quotation_sent'))
  ) into result;
  return result;
end $$;
revoke all on function visitor_actions(date, date) from public, anon;
grant execute on function visitor_actions(date, date) to authenticated, service_role;

select (select count(*) from page_views) as page_views_kept,
       (select count(*) from visitor_reports where sent_at is not null) as reports_sent;
