-- Qué Onda Travel customer accounts
-- Apply only after reviewing in a non-production Supabase environment.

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

drop policy if exists "Customers can read bookings by their account email" on public.booking_requests;
create policy "Customers can read bookings by their account email"
  on public.booking_requests for select to authenticated
  using (
    lower(customer_email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
  );

grant select, insert, update on public.customer_profiles to authenticated;
grant select on public.booking_requests to authenticated;
