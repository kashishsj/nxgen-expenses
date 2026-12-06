-- NXGen Expenses database setup (run once in Supabase SQL Editor).
-- The only public client credential used by this app is the Supabase anon/publishable key.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 100),
  email text not null,
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

-- A second admin promotion will fail at the database level.
create unique index if not exists profiles_single_admin_idx on public.profiles(role) where role = 'admin';
create index if not exists profiles_name_idx on public.profiles(full_name);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('expense', 'earning')),
  category text not null,
  amount numeric(12,2) not null check (amount > 0 and amount <= 999999999),
  description text not null check (char_length(trim(description)) between 1 and 240),
  transaction_date date not null check (transaction_date <= current_date),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transactions_category_type_check check (
    (transaction_type = 'expense' and category in ('Food', 'Travel', 'Others')) or
    (transaction_type = 'earning' and category in ('Salary', 'Reimbursement', 'Other Earnings'))
  )
);

create index if not exists transactions_user_date_idx on public.transactions(user_id, transaction_date desc);
create index if not exists transactions_date_idx on public.transactions(transaction_date desc);
create index if not exists transactions_category_idx on public.transactions(category);

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists transactions_touch_updated_at on public.transactions;
create trigger transactions_touch_updated_at before update on public.transactions
for each row execute function public.touch_updated_at();

-- Create a member profile for each new Auth user. Role is never copied from
-- user metadata, so a public registration cannot choose its own role.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  requested_name text;
begin
  requested_name := nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
  if requested_name is null or char_length(requested_name) < 2 or char_length(requested_name) > 100 then
    requested_name := split_part(coalesce(new.email, 'Member'), '@', 1);
  end if;
  insert into public.profiles (id, full_name, email, role)
  values (new.id, requested_name, coalesce(new.email, ''), 'member');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_nxgen on auth.users;
create trigger on_auth_user_created_nxgen after insert on auth.users
for each row execute function public.handle_new_user();

-- SECURITY DEFINER avoids recursive profile RLS checks while policies ask
-- whether the signed-in user is the authorized admin.
create or replace function public.is_nxgen_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;
revoke all on function public.is_nxgen_admin() from public;
grant execute on function public.is_nxgen_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.transactions enable row level security;

drop policy if exists "Profiles: read own or admin" on public.profiles;
create policy "Profiles: read own or admin" on public.profiles
for select to authenticated
using (id = (select auth.uid()) or (select public.is_nxgen_admin()));

-- Do not add profile INSERT/UPDATE/DELETE policies for logged-in users. The
-- auth trigger creates profiles, and only the database owner promotes admins.

drop policy if exists "Transactions: read own or admin" on public.transactions;
create policy "Transactions: read own or admin" on public.transactions
for select to authenticated
using (user_id = (select auth.uid()) or (select public.is_nxgen_admin()));

drop policy if exists "Transactions: insert own" on public.transactions;
create policy "Transactions: insert own" on public.transactions
for insert to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Transactions: update own" on public.transactions;
create policy "Transactions: update own" on public.transactions
for update to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "Transactions: delete own" on public.transactions;
create policy "Transactions: delete own" on public.transactions
for delete to authenticated
using (user_id = (select auth.uid()));

grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;

-- ADMIN SETUP — after registering your account, run this as project owner in
-- SQL Editor. Replace the email with the exact email you registered with.
-- Because of profiles_single_admin_idx, only one account can hold the role.
-- update public.profiles set role = 'admin' where email = 'you@example.com';

