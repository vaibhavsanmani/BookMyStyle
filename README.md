# 💈 BarberFlow - Premium Barbershop & Salon Platform

BarberFlow is a production-grade, multi-portal cross-platform mobile application built with **React Native**, **Expo Router**, **NativeWind (Tailwind CSS v4)**, and **Supabase (PostgreSQL)**.

---

## 🏗️ Architecture & Folder Structure

```
barberflow/
├── src/
│   ├── app/                      # File-based Routing (Expo Router)
│   │   ├── (tabs)/               # Customer Portal Routes (Explore, Bookings, Favorites, Profile)
│   │   ├── (owner)/              # Shop Owner Portal Routes (Revenue Analytics, Staff, Services, Profile)
│   │   ├── (employee)/           # Barber/Employee Portal Routes (Schedule, Analytics, Profile)
│   │   ├── login.tsx             # Role-based Login Screen
│   │   ├── register.tsx          # Role-based Signup Screen (with OTP & Password Strength)
│   │   ├── shop-setup.tsx        # 4-Step Shop Owner Onboarding Wizard
│   │   ├── slot.tsx              # Slot & Barber Selection
│   │   ├── checkout.tsx          # Ticket Pass & Pay at Shop Checkout
│   │   └── notifications.tsx     # Notification Center
│   ├── components/               # Modular Reusable UI Components
│   ├── config/                   # Centralized Environment & App Config
│   │   └── env.ts
│   ├── context/                  # Global State Management
│   │   └── ThemeContext.tsx      # Reactive Light/Dark Mode Context
│   ├── lib/                      # External Client Configurations
│   │   └── supabase.ts           # Supabase Client with Cross-Platform AsyncStorage
│   ├── services/                 # Scalable API Service Layer
│   │   └── api.ts                # Error-handled API methods (shopService, bookingService, barberService)
│   └── types/                    # Centralized TypeScript Data Models & Interfaces
│       └── index.ts              # Data Models (Shop, Barber, Service, Booking, UserProfile)
├── database_schema.sql           # PostgreSQL Supabase Database Schema & RLS Policies
├── tailwind.config.js            # Airbnb Styled Theme Configuration (#FF385C)
└── .env                          # Environment Variables
```

---

## 🌟 Key Modules & Portals

### 💈 1. Customer Portal (`(tabs)`)
- **Explore (`index.tsx`)**: Dynamic search, location picker, rating/distance sort, and shop category filters (*UNISEX*, *MEN*, *WOMEN*).
- **Slot Selection (`slot.tsx`)**: Master barber selection, date picker, multi-row **AM/PM time slot grid** (*"one line after another"*), and About/Reviews tabs.
- **Checkout (`checkout.tsx`)**: Safe-area aware header, **BookMyShow-style Ticket Pass** card with perforated edge divider, *"Pay at Shop"*, **0%–100% loading progress screen**, and native **haptic feedback** (`expo-haptics`).

### 📊 2. Shop Owner Portal (`(owner)`)
- **Revenue Analytics (`dashboard.tsx`)**: Timeframe pills (*Daily, Weekly, Monthly, Yearly*), month & year selector modals, and an **SVG Donut Chart** matching premium analytics standards.
- **Staff Management (`staff.tsx`)**: Highlight cards (*Total Staff, Best Performer, Top Earner*), staff directory, and edit/delete actions with smooth `LayoutAnimation`.
- **Services Manager (`services.tsx`)**: Top-right `+` button to add services, category tabs, and edit/delete pricing in **₹**.
- **Shop Profile Management (`profile.tsx`)**: Manage shop cover photo upload, location, operating hours (Apple-style scroll picker), amenities, and categories.

### ✂️ 3. Employee / Barber Portal (`(employee)`)
- **My Schedule (`schedule.tsx`)**: Assigned appointment queue, **"Call" button** connected to native phone dialer, "Mark Service Completed" success animation, and **bottom-right floating `+` watermark button** to add direct/offline appointments for clients who can't use the app.
- **Individual Analytics (`analytics.tsx`)**: Personal revenue generated, estimated 40% commission payout in **₹**, tips earned, client ratings (4.9 ★), and month/year selector switches for checking past income.

---

## 🎨 Design System & Theme
- **Airbnb Brand Color**: `#FF385C` (Coral / Rose).
- **Dark Mode**: Deep rich black background (`bg-zinc-950`) without blocky grey header breaks.
- **Localization**: Tailored for **Kolhapur** locations (*Tarabai Park, Shahupuri, Rajarampuri*) and Indian Rupee (**₹**) currency.

---

## 🚀 Getting Started

1. **Install Dependencies**:
   ```bash
   npm install
   ```

2. **Configure Environment Variables**:
   Create or verify `.env` file at project root:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
   EXPO_ROUTER_DISABLE_RN_NAVIGATION_CHECK=1
   ```

3. **Start Development Server**:
   ```bash
   npx expo start -c
   ```

4. **Verify TypeScript Integrity**:
   ```bash
   npx tsc --noEmit
   ```
