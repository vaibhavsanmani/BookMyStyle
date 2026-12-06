-- =====================================================
-- BARBERFLOW DATABASE SCHEMA FOR SUPABASE (POSTGRESQL)
-- =====================================================

-- 1. PROFILES TABLE (Customers & Shop Owners)
create table if not exists profiles (
  id uuid references auth.users on delete cascade primary key,
  full_name text not null,
  email text unique not null,
  role text default 'customer' check (role in ('customer', 'shop_owner', 'barber')),
  phone text,
  gender text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. SHOPS TABLE (Kolhapur Salons & Barbershops)
create table if not exists shops (
  id uuid default gen_random_uuid() primary key,
  name text not null,
  type text default 'UNISEX' check (type in ('UNISEX', 'MEN', 'WOMEN')),
  address text not null,
  rating numeric(2,1) default 4.8,
  reviews_count integer default 100,
  image_url text,
  owner_id uuid references profiles(id),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. BARBERS TABLE
create table if not exists barbers (
  id uuid default gen_random_uuid() primary key,
  shop_id uuid references shops(id) on delete cascade,
  name text not null,
  role text not null,
  avatar_url text,
  rating numeric(2,1) default 4.9,
  lunch_break text default '01:00 PM - 02:00 PM',
  max_daily_slots integer default 15,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 4. SERVICES TABLE
create table if not exists services (
  id uuid default gen_random_uuid() primary key,
  shop_id uuid references shops(id) on delete cascade,
  name text not null,
  duration text not null,
  price numeric(10,2) not null,
  description text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 5. BOOKINGS TABLE (Appointments)
create table if not exists bookings (
  id text primary key, -- e.g. 'BF-8902'
  customer_id uuid references profiles(id),
  shop_id uuid references shops(id),
  barber_id uuid references barbers(id),
  date text not null,
  time text not null,
  total_price text not null,
  payment_status text default 'Pay at Shop',
  status text default 'upcoming' check (status in ('upcoming', 'completed', 'cancelled')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- =====================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =====================================================
alter table profiles enable row level security;
alter table shops enable row level security;
alter table barbers enable row level security;
alter table services enable row level security;
alter table bookings enable row level security;

-- Allow public insert & read for profiles
drop policy if exists "Allow public insert profiles" on profiles;
create policy "Allow public insert profiles" on profiles for insert with check (true);

drop policy if exists "Allow public read profiles" on profiles;
create policy "Allow public read profiles" on profiles for select using (true);

drop policy if exists "Allow user update own profile" on profiles;
create policy "Allow user update own profile" on profiles for update using (auth.uid() = id);

-- Public read access for shops, barbers, services
drop policy if exists "Allow public read shops" on shops;
create policy "Allow public read shops" on shops for select using (true);

drop policy if exists "Allow public insert shops" on shops;
create policy "Allow public insert shops" on shops for insert with check (true);

drop policy if exists "Allow public read barbers" on barbers;
create policy "Allow public read barbers" on barbers for select using (true);

drop policy if exists "Allow public read services" on services;
create policy "Allow public read services" on services for select using (true);

-- Bookings policies
drop policy if exists "Allow public read bookings" on bookings;
create policy "Allow public read bookings" on bookings for select using (true);

drop policy if exists "Allow public insert bookings" on bookings;
create policy "Allow public insert bookings" on bookings for insert with check (true);

drop policy if exists "Allow public update bookings" on bookings;
create policy "Allow public update bookings" on bookings for update using (true);

-- =====================================================
-- AUTOMATIC PROFILES CREATION TRIGGER FOR AUTH USERS
-- =====================================================
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name, email, role, phone, gender)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', 'User'),
    new.email,
    coalesce(new.raw_user_meta_data->>'role', 'customer'),
    new.raw_user_meta_data->>'phone',
    new.raw_user_meta_data->>'gender'
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    phone = excluded.phone,
    gender = excluded.gender;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
