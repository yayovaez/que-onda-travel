-- Qué Onda Travel customer accounts
-- Review and apply in a non-production Supabase environment before production.

create table if not exists public.customer_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 2 and 100),
  phone text not null check (char_length(trim(phone)) between 7 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.customer_profiles enable row level security;

drop policy if exists "Customers can read own profile" on public.customer_profiles;
create policy "Customers can read own profile"
  on public.customer_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Customers can create own profile" on public.customer_profiles;
create policy "Customers can create own profile"
  on public.customer_profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Customers can update own profile" on public.customer_profiles;
create policy "Customers can update own profile"
  on public.customer_profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- A verified Auth email is required before a customer can read matching bookings.
create or replace function public.customer_can_read_booking(booking_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and lower(u.email) = lower(booking_email)
  );
$$;

revoke all on function public.customer_can_read_booking(text) from public;
grant execute on function public.customer_can_read_booking(text) to authenticated;

drop policy if exists "Customers can read bookings by their account email" on public.booking_requests;
create policy "Customers can read bookings by their account email"
  on public.booking_requests for select to authenticated
  using (public.customer_can_read_booking(customer_email));

grant select, insert, update on public.customer_profiles to authenticated;
grant select on public.booking_requests to authenticated;
