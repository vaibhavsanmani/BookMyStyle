import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle, G } from 'react-native-svg';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';

/* ------------------------------------------------------------------ */
/* Config + types                                                      */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
const TIMEFRAMES = ['Daily', 'Weekly', 'Monthly', 'Yearly'] as const;
type Timeframe = (typeof TIMEFRAMES)[number];
type Basis = 'completed' | 'booked';
type Colors = Record<string, string>;

const SERVICE_COLORS = ['#BD003D', '#F59E0B', '#10B981', '#3B82F6', '#8B5CF6', '#EC4899'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type ShopRow = {
  id: string;
  name: string;
  opens_at: string | null;
  closes_at: string | null;
  active_days: number[] | null;
};

type Booking = {
  date: Date; // local midnight of the booking day
  minutes: number | null; // start time, minutes since midnight
  status: string;
  price: number;
  service: string;
  barber: string;
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const parsePrice = (v: any) => parseFloat(String(v ?? 0).replace(/[^\d.]/g, '')) || 0;

// "YYYY-MM-DD..." -> local Date (no timezone shifting)
const parseDay = (s: any): Date | null => {
  const m = String(s ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
};

const toMinutes = (raw: any): number | null => {
  const m = String(raw ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const p = m[3]?.toUpperCase();
  if (p === 'PM' && h !== 12) h += 12;
  if (p === 'AM' && h === 12) h = 0;
  return h * 60 + min;
};

// Indian digit grouping: 1,23,456
const formatINR = (n: number) => {
  const rounded = Math.round(n * 100) / 100;
  const [intPart, dec] = Math.abs(rounded).toFixed(2).split('.');
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${rounded < 0 ? '-' : ''}${CURRENCY}${grouped}${dec === '00' ? '' : `.${dec}`}`;
};

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabelOf = (key: string) => {
  const [y, m] = key.split('-');
  return `${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}`;
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const getOpenStatus = (shop: ShopRow | null) => {
  if (!shop?.opens_at || !shop?.closes_at) return null;
  const open = toMinutes(shop.opens_at);
  const close = toMinutes(shop.closes_at);
  if (open == null || close == null) return null;
  const now = new Date();
  const today = (now.getDay() + 6) % 7;
  const days = Array.isArray(shop.active_days) ? shop.active_days : [0, 1, 2, 3, 4, 5, 6];
  const cur = now.getHours() * 60 + now.getMinutes();
  if (!days.includes(today)) return { open: false, label: 'Closed today' };
  const isOpen = close > open ? cur >= open && cur < close : cur >= open || cur < close;
  return isOpen ? { open: true, label: 'Open & Active' } : { open: false, label: 'Closed now' };
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function OwnerRevenueDashboard() {
  const { isDarkMode, toggleDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    track: isDarkMode ? '#27272A' : '#EDEAEA',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    dark: isDarkMode ? '#FAFAFA' : '#18181B',
    onDark: isDarkMode ? '#18181B' : '#FFFFFF',
    accent: '#BD003D',
  };

  const cardShadow = {
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  } as const;

  /* ---- data ---- */
  const [shops, setShops] = useState<ShopRow[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loggedIn, setLoggedIn] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  /* ---- selections ---- */
  const [timeframe, setTimeframe] = useState<Timeframe>('Monthly');
  const [basis, setBasis] = useState<Basis>('completed');
  const [selectedMonth, setSelectedMonth] = useState(monthKey(new Date()));
  const [selectedYear, setSelectedYear] = useState(String(new Date().getFullYear()));
  const [monthModal, setMonthModal] = useState(false);
  const [yearModal, setYearModal] = useState(false);

  const shop = shops.find((s) => s.id === selectedShopId) ?? null;

  /* ---- load the owner's shops, then that shop's bookings ---- */
  const loadBookings = useCallback(async (shopId: string) => {
    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .eq('shop_id', shopId)
      .limit(5000);
    if (error) throw error;

    const mapped: Booking[] = [];
    (data ?? []).forEach((b: any) => {
      const day = parseDay(b.date);
      if (!day) return;
      mapped.push({
        date: day,
        minutes: toMinutes(b.time),
        status: String(b.status ?? 'upcoming'),
        price: parsePrice(b.total_price),
        service: b.service_name || 'Service',
        barber: b.barber_name || 'Unassigned',
      });
    });
    setBookings(mapped);
  }, []);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoggedIn(false);
        return;
      }
      setLoggedIn(true);

      const { data, error } = await supabase
        .from('shops')
        .select('id,name,opens_at,closes_at,active_days')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: true })
        .limit(1);
      if (error) throw error;

      const list = (data ?? []).map((s: any) => ({ ...s, id: String(s.id) })) as ShopRow[];
      setShops(list);

      const activeId =
        selectedShopId && list.some((s) => s.id === selectedShopId)
          ? selectedShopId
          : (list[0]?.id ?? null);
      setSelectedShopId(activeId);

      if (activeId) await loadBookings(activeId);
      else setBookings([]);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Revenue load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load your revenue.');
    }
  }, [selectedShopId, loadBookings]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await loadAll();
        if (active) setIsLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [loadAll])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadAll();
    setRefreshing(false);
  };

  /* ---- which bookings count as revenue ---- */
  const counted = useMemo(
    () =>
      bookings.filter((b) =>
        basis === 'completed' ? b.status === 'completed' : b.status !== 'cancelled'
      ),
    [bookings, basis]
  );

  /* ---- month / year pickers built from real data ---- */
  const monthOptions = useMemo(() => {
    const keys = new Set<string>([monthKey(new Date())]);
    counted.forEach((b) => keys.add(monthKey(b.date)));
    bookings.forEach((b) => keys.add(monthKey(b.date)));
    return Array.from(keys)
      .sort()
      .reverse()
      .slice(0, 12)
      .map((key) => ({
        key,
        label: monthLabelOf(key),
        total: counted.filter((b) => monthKey(b.date) === key).reduce((s, b) => s + b.price, 0),
      }));
  }, [counted, bookings]);

  const yearOptions = useMemo(() => {
    const keys = new Set<string>([String(new Date().getFullYear())]);
    bookings.forEach((b) => keys.add(String(b.date.getFullYear())));
    return Array.from(keys)
      .sort()
      .reverse()
      .map((key) => ({
        key,
        total: counted
          .filter((b) => String(b.date.getFullYear()) === key)
          .reduce((s, b) => s + b.price, 0),
      }));
  }, [counted, bookings]);

  /* ---- the selected period and the one before it ---- */
  const { start, end, prevStart, prevEnd, periodLabel, prevLabel } = useMemo(() => {
    const today = startOfDay(new Date());

    if (timeframe === 'Daily') {
      return {
        start: today,
        end: addDays(today, 1),
        prevStart: addDays(today, -1),
        prevEnd: today,
        periodLabel: 'Today',
        prevLabel: 'yesterday',
      };
    }
    if (timeframe === 'Weekly') {
      const monday = addDays(today, -((today.getDay() + 6) % 7));
      return {
        start: monday,
        end: addDays(monday, 7),
        prevStart: addDays(monday, -7),
        prevEnd: monday,
        periodLabel: 'This week',
        prevLabel: 'last week',
      };
    }
    if (timeframe === 'Monthly') {
      const [y, m] = selectedMonth.split('-').map((n) => parseInt(n, 10));
      return {
        start: new Date(y, m - 1, 1),
        end: new Date(y, m, 1),
        prevStart: new Date(y, m - 2, 1),
        prevEnd: new Date(y, m - 1, 1),
        periodLabel: monthLabelOf(selectedMonth),
        prevLabel: 'last month',
      };
    }
    const y = parseInt(selectedYear, 10);
    return {
      start: new Date(y, 0, 1),
      end: new Date(y + 1, 0, 1),
      prevStart: new Date(y - 1, 0, 1),
      prevEnd: new Date(y, 0, 1),
      periodLabel: `Year ${selectedYear}`,
      prevLabel: 'last year',
    };
  }, [timeframe, selectedMonth, selectedYear]);

  const inRange = (b: Booking, s: Date, e: Date) => b.date >= s && b.date < e;

  const periodBookings = useMemo(() => counted.filter((b) => inRange(b, start, end)), [counted, start, end]);
  const prevBookings = useMemo(
    () => counted.filter((b) => inRange(b, prevStart, prevEnd)),
    [counted, prevStart, prevEnd]
  );

  const revenue = periodBookings.reduce((s, b) => s + b.price, 0);
  const prevRevenue = prevBookings.reduce((s, b) => s + b.price, 0);

  const growth = (() => {
    if (prevRevenue > 0) {
      const pct = ((revenue - prevRevenue) / prevRevenue) * 100;
      return { up: pct >= 0, text: `${pct >= 0 ? '+' : ''}${Math.round(pct)}% vs ${prevLabel}` };
    }
    if (revenue > 0) return { up: true, text: `New vs ${prevLabel}` };
    return { up: true, text: 'No data yet' };
  })();

  const upcomingCount = useMemo(() => {
    const today = startOfDay(new Date());
    return bookings.filter((b) => b.status === 'upcoming' && b.date >= today).length;
  }, [bookings]);

  /* ---- bar chart buckets ---- */
  const chart = useMemo(() => {
    let labels: string[] = [];
    let values: number[] = [];

    if (timeframe === 'Daily') {
      const openH = shop?.opens_at ? Math.floor((toMinutes(shop.opens_at) ?? 540) / 60) : 9;
      let closeH = shop?.closes_at ? Math.ceil((toMinutes(shop.closes_at) ?? 1260) / 60) : 21;
      if (closeH <= openH) closeH = 24;
      const hours = Array.from({ length: Math.min(closeH - openH, 14) }, (_, i) => openH + i);
      labels = hours.map((h) => `${h % 12 === 0 ? 12 : h % 12}${h >= 12 ? 'p' : 'a'}`);
      values = hours.map((h) =>
        periodBookings
          .filter((b) => b.minutes != null && Math.floor(b.minutes / 60) === h)
          .reduce((s, b) => s + b.price, 0)
      );
    } else if (timeframe === 'Weekly') {
      labels = WEEKDAY_LABELS;
      values = WEEKDAY_LABELS.map((_, i) =>
        periodBookings.filter((b) => (b.date.getDay() + 6) % 7 === i).reduce((s, b) => s + b.price, 0)
      );
    } else if (timeframe === 'Monthly') {
      const daysInMonth = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
      const weeks = Math.ceil(daysInMonth / 7);
      labels = Array.from({ length: weeks }, (_, i) => `W${i + 1}`);
      values = labels.map((_, i) =>
        periodBookings
          .filter((b) => Math.ceil(b.date.getDate() / 7) === i + 1)
          .reduce((s, b) => s + b.price, 0)
      );
    } else {
      labels = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
      values = labels.map((_, i) =>
        periodBookings.filter((b) => b.date.getMonth() === i).reduce((s, b) => s + b.price, 0)
      );
    }
    return { labels, values, max: Math.max(...values, 0) };
  }, [timeframe, periodBookings, shop?.opens_at, shop?.closes_at, end]);

  /* ---- service share + top barbers ---- */
  const serviceBreakdown = useMemo(() => {
    const map: Record<string, { count: number; earnings: number }> = {};
    periodBookings.forEach((b) => {
      map[b.service] = map[b.service] ?? { count: 0, earnings: 0 };
      map[b.service].count += 1;
      map[b.service].earnings += b.price;
    });
    const total = Object.values(map).reduce((s, v) => s + v.earnings, 0);
    return Object.entries(map)
      .map(([name, v]) => ({
        name,
        count: v.count,
        earnings: v.earnings,
        share: total > 0 ? v.earnings / total : 0,
      }))
      .sort((a, b) => b.earnings - a.earnings)
      .map((item, i) => ({ ...item, color: SERVICE_COLORS[i % SERVICE_COLORS.length] }));
  }, [periodBookings]);

  const topBarbers = useMemo(() => {
    const map: Record<string, { count: number; earnings: number }> = {};
    periodBookings.forEach((b) => {
      map[b.barber] = map[b.barber] ?? { count: 0, earnings: 0 };
      map[b.barber].count += 1;
      map[b.barber].earnings += b.price;
    });
    const max = Math.max(...Object.values(map).map((v) => v.earnings), 0);
    return Object.entries(map)
      .map(([name, v]) => ({ name, ...v, ratio: max > 0 ? v.earnings / max : 0 }))
      .sort((a, b) => b.earnings - a.earnings)
      .slice(0, 3);
  }, [periodBookings]);

  const status = getOpenStatus(shop);

  /* ---- donut geometry ---- */
  const size = 180;
  const stroke = 26;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const renderPicker = (
    visible: boolean,
    onClose: () => void,
    title: string,
    options: { key: string; label: string; total: number }[],
    selected: string,
    onSelect: (key: string) => void
  ) => (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable onPress={onClose} className="absolute inset-0 bg-black/50" />
        <View className="rounded-t-[32px] p-6 pb-8" style={{ backgroundColor: colors.card, maxHeight: '75%' }}>
          <View className="flex-row items-center justify-between mb-4">
            <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
              {title}
            </Text>
            <Pressable
              onPress={onClose}
              className="h-9 w-9 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.soft }}
            >
              <Feather name="x" size={18} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {options.map((o) => {
              const on = selected === o.key;
              return (
                <Pressable
                  key={o.key}
                  onPress={() => {
                    onSelect(o.key);
                    onClose();
                  }}
                  className="flex-row items-center justify-between rounded-2xl px-4 py-4 mb-2.5"
                  style={{ backgroundColor: on ? colors.accent : colors.soft }}
                >
                  <Text className="font-bold text-[14px]" style={{ color: on ? '#FFFFFF' : colors.text }}>
                    {o.label}
                  </Text>
                  <Text
                    className="font-extrabold text-[14px]"
                    style={{ color: on ? '#FFFFFF' : colors.accent }}
                  >
                    {formatINR(o.total)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );

  /* ---- states without a dashboard ---- */
  if (!isLoading && (!loggedIn || (!loadError && shops.length === 0))) {
    return (
      <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
        <View className="flex-1 items-center justify-center px-8">
          <View
            className="h-20 w-20 rounded-full items-center justify-center mb-5"
            style={{ backgroundColor: colors.pink }}
          >
            <MaterialCommunityIcons
              name={loggedIn ? 'storefront-outline' : 'lock-outline'}
              size={32}
              color={colors.accent}
            />
          </View>
          <Text className="font-extrabold text-[20px] mb-1.5 text-center" style={{ color: colors.text }}>
            {loggedIn ? 'No shop registered yet' : 'Log in to see your revenue'}
          </Text>
          <Text className="text-[14px] text-center leading-[21px]" style={{ color: colors.muted }}>
            {loggedIn
              ? 'Register your barbershop to start tracking bookings and revenue.'
              : 'Sign in with your shop owner account to view analytics.'}
          </Text>
          <Pressable
            onPress={() => router.push(loggedIn ? '/shop-setup' : '/login')}
            className="flex-row items-center rounded-full px-7 py-4 mt-6 active:opacity-90"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-extrabold text-[14px] mr-2">
              {loggedIn ? 'Register My Shop' : 'Log In'}
            </Text>
            <Feather name="arrow-right" size={16} color="#FFFFFF" />
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-center justify-between mb-4">
          <View className="flex-1 mr-3">
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              Revenue
            </Text>
          </View>

          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() => router.push('/notifications')}
              className="h-11 w-11 rounded-full items-center justify-center active:opacity-80"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <Feather name="bell" size={19} color={colors.text} />
            </Pressable>
          </View>
        </View>

        {/* TIMEFRAME */}
        <View className="flex-row rounded-full p-1.5" style={{ backgroundColor: colors.track }}>
          {TIMEFRAMES.map((tf) => {
            const on = timeframe === tf;
            return (
              <Pressable
                key={tf}
                onPress={() => setTimeframe(tf)}
                className="flex-1 items-center rounded-full py-2.5"
                style={on ? { backgroundColor: colors.card, ...cardShadow } : undefined}
              >
                <Text
                  className="font-bold text-[12px]"
                  style={{ color: on ? colors.text : colors.muted }}
                >
                  {tf}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* month / year selectors */}
        {timeframe === 'Monthly' || timeframe === 'Yearly' ? (
          <Pressable
            onPress={() => (timeframe === 'Monthly' ? setMonthModal(true) : setYearModal(true))}
            className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 mt-3 active:opacity-90"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <View className="flex-row items-center">
              <Feather name="calendar" size={15} color={colors.accent} />
              <Text className="font-bold text-[13px] ml-2.5" style={{ color: colors.text }}>
                {timeframe === 'Monthly' ? 'Month: ' : 'Year: '}
                <Text style={{ color: colors.accent }}>
                  {timeframe === 'Monthly' ? monthLabelOf(selectedMonth) : selectedYear}
                </Text>
              </Text>
            </View>
            <Feather name="chevron-down" size={16} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 60 }}
      >
        {isLoading ? (
          <View className="py-20 items-center">
            <ActivityIndicator color={colors.accent} />
            <Text className="text-[13px] mt-3" style={{ color: colors.muted }}>
              Crunching your numbers...
            </Text>
          </View>
        ) : loadError ? (
          <View className="rounded-2xl p-5 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <Feather name="wifi-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load revenue
            </Text>
            <Text className="text-[12px] text-center mt-1" style={{ color: colors.muted }}>
              {loadError}
            </Text>
            <Pressable
              onPress={onRefresh}
              className="rounded-full px-5 py-2.5 mt-4"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-bold text-[12px]">Try again</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* BASIS TOGGLE */}
            <View className="flex-row gap-2 mb-3">
              {(
                [
                  { id: 'completed', label: 'Completed only' },
                  { id: 'booked', label: 'All booked' },
                ] as const
              ).map((o) => {
                const on = basis === o.id;
                return (
                  <Pressable
                    key={o.id}
                    onPress={() => setBasis(o.id)}
                    className="flex-row items-center rounded-full px-4 py-2"
                    style={{
                      backgroundColor: on ? colors.dark : colors.card,
                      borderWidth: 1,
                      borderColor: on ? colors.dark : colors.border,
                    }}
                  >
                    {on ? (
                      <Feather name="check" size={12} color={colors.onDark} style={{ marginRight: 5 }} />
                    ) : null}
                    <Text
                      className="font-bold text-[12px]"
                      style={{ color: on ? colors.onDark : colors.text }}
                    >
                      {o.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* MAIN REVENUE CARD */}
            <View
              className="rounded-[32px] p-6 mb-4 overflow-hidden"
              style={{ backgroundColor: colors.accent }}
            >
              <View
                className="absolute rounded-full"
                style={{
                  right: -30,
                  bottom: -40,
                  width: 170,
                  height: 170,
                  backgroundColor: 'rgba(255,255,255,0.1)',
                }}
              />

              <View className="flex-row items-center justify-between mb-2">
                <Text
                  className="text-[11px] font-bold tracking-wider flex-1 mr-2"
                  style={{ color: 'rgba(255,255,255,0.8)' }}
                  numberOfLines={1}
                >
                  {timeframe.toUpperCase()} REVENUE • {periodLabel.toUpperCase()}
                </Text>
                <View
                  className="flex-row items-center rounded-full px-3 py-1.5"
                  style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}
                >
                  <Feather
                    name={growth.up ? 'trending-up' : 'trending-down'}
                    size={11}
                    color="#FFFFFF"
                  />
                  <Text className="text-white font-extrabold text-[10px] ml-1">{growth.text}</Text>
                </View>
              </View>

              <Text className="text-white font-black text-[40px] tracking-tight mb-4">
                {formatINR(revenue)}
              </Text>

              <View
                className="flex-row pt-4"
                style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)' }}
              >
                <View className="flex-1">
                  <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                    {basis === 'completed' ? 'COMPLETED' : 'BOOKINGS'}
                  </Text>
                  <Text className="text-white font-extrabold text-[15px] mt-0.5">
                    {periodBookings.length}
                  </Text>
                </View>
                <View style={{ width: 1, backgroundColor: 'rgba(255,255,255,0.2)' }} />
                <View className="flex-1 pl-4">
                  <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                    UPCOMING
                  </Text>
                  <Text className="text-white font-extrabold text-[15px] mt-0.5">{upcomingCount}</Text>
                </View>
                <View style={{ width: 1, backgroundColor: 'rgba(255,255,255,0.2)' }} />
                <View className="flex-1 pl-4">
                  <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                    SHOP STATUS
                  </Text>
                  <Text className="text-white font-extrabold text-[15px] mt-0.5" numberOfLines={1}>
                    {status?.label ?? '—'}
                  </Text>
                </View>
              </View>
            </View>

            {/* TREND CHART */}
            <View className="rounded-[28px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View className="flex-row items-center justify-between mb-4">
                <View className="flex-row items-center">
                  <View
                    className="h-9 w-9 rounded-xl items-center justify-center mr-3"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Feather name="bar-chart-2" size={16} color={colors.accent} />
                  </View>
                  <Text className="font-extrabold text-[16px]" style={{ color: colors.text }}>
                    Revenue Trend
                  </Text>
                </View>
                {chart.max > 0 ? (
                  <Text className="text-[11px] font-semibold" style={{ color: colors.muted }}>
                    Peak {formatINR(chart.max)}
                  </Text>
                ) : null}
              </View>

              {chart.max === 0 ? (
                <View className="items-center py-8">
                  <Text className="text-[13px]" style={{ color: colors.muted }}>
                    No revenue in this period yet.
                  </Text>
                </View>
              ) : (
                <View className="flex-row items-end justify-between" style={{ height: 130 }}>
                  {chart.values.map((v, i) => {
                    const isPeak = v === chart.max && v > 0;
                    return (
                      <View key={i} className="flex-1 items-center justify-end" style={{ height: 130 }}>
                        <View
                          className="rounded-t-lg"
                          style={{
                            width: '62%',
                            maxWidth: 28,
                            height: Math.max((v / chart.max) * 100, v > 0 ? 6 : 3),
                            backgroundColor: isPeak ? colors.accent : v > 0 ? '#E9A3B5' : colors.track,
                          }}
                        />
                        <Text className="text-[10px] mt-1.5 font-semibold" style={{ color: colors.muted }}>
                          {chart.labels[i]}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* DONUT: EARNINGS SHARE BY SERVICE */}
            <View className="rounded-[28px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View className="flex-row items-center justify-between mb-4">
                <View className="flex-row items-center flex-1 mr-2">
                  <View
                    className="h-9 w-9 rounded-xl items-center justify-center mr-3"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Feather name="pie-chart" size={16} color={colors.accent} />
                  </View>
                  <Text className="font-extrabold text-[16px]" style={{ color: colors.text }}>
                    Earnings by Service
                  </Text>
                </View>
                <Text className="font-extrabold text-[12px]" style={{ color: colors.accent }}>
                  {formatINR(revenue)}
                </Text>
              </View>

              <View className="items-center justify-center my-2">
                <View className="items-center justify-center">
                  <Svg width={size} height={size}>
                    <G rotation="-90" origin={`${size / 2}, ${size / 2}`}>
                      {/* base ring */}
                      <Circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        stroke={colors.track}
                        strokeWidth={stroke}
                        fill="transparent"
                      />
                      {(() => {
                        let acc = 0;
                        return serviceBreakdown.map((item) => {
                          const len = circumference * item.share;
                          const gap = serviceBreakdown.length > 1 ? 3 : 0;
                          const circle = (
                            <Circle
                              key={item.name}
                              cx={size / 2}
                              cy={size / 2}
                              r={radius}
                              stroke={item.color}
                              strokeWidth={stroke}
                              strokeDasharray={`${Math.max(len - gap, 0)} ${circumference}`}
                              strokeDashoffset={-acc}
                              fill="transparent"
                            />
                          );
                          acc += len;
                          return circle;
                        });
                      })()}
                    </G>
                  </Svg>

                  <View className="absolute inset-0 items-center justify-center">
                    <Text className="text-[10px] font-bold tracking-wider" style={{ color: colors.muted }}>
                      TOP SHARE
                    </Text>
                    <Text className="font-black text-[22px] mt-0.5" style={{ color: colors.text }}>
                      {serviceBreakdown[0] ? `${Math.round(serviceBreakdown[0].share * 100)}%` : '--'}
                    </Text>
                  </View>
                </View>
              </View>

              {serviceBreakdown.length === 0 ? (
                <Text className="text-[13px] text-center mt-3" style={{ color: colors.muted }}>
                  No services in this period yet.
                </Text>
              ) : (
                <View className="mt-4 pt-2" style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
                  {serviceBreakdown.map((item, i) => (
                    <View
                      key={item.name}
                      className="flex-row items-center justify-between py-3"
                      style={{
                        borderBottomWidth: i === serviceBreakdown.length - 1 ? 0 : 1,
                        borderBottomColor: colors.border,
                      }}
                    >
                      <View className="flex-row items-center flex-1 mr-4">
                        <View
                          className="h-3.5 w-3.5 rounded-full mr-3"
                          style={{ backgroundColor: item.color }}
                        />
                        <View className="flex-1">
                          <Text
                            className="font-bold text-[14px]"
                            style={{ color: colors.text }}
                            numberOfLines={1}
                          >
                            {item.name}
                          </Text>
                          <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                            {item.count} {item.count === 1 ? 'service' : 'services'} •{' '}
                            {Math.round(item.share * 100)}%
                          </Text>
                        </View>
                      </View>
                      <Text className="font-black text-[15px]" style={{ color: colors.accent }}>
                        {formatINR(item.earnings)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* TOP BARBERS */}
            <View className="rounded-[28px] p-5" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View className="flex-row items-center mb-4">
                <View
                  className="h-9 w-9 rounded-xl items-center justify-center mr-3"
                  style={{ backgroundColor: colors.pink }}
                >
                  <MaterialCommunityIcons name="content-cut" size={16} color={colors.accent} />
                </View>
                <Text className="font-extrabold text-[16px]" style={{ color: colors.text }}>
                  Top Barbers
                </Text>
              </View>

              {topBarbers.length === 0 ? (
                <Text className="text-[13px]" style={{ color: colors.muted }}>
                  No barber activity in this period yet.
                </Text>
              ) : (
                topBarbers.map((b, i) => (
                  <View key={b.name} className={i === topBarbers.length - 1 ? '' : 'mb-4'}>
                    <View className="flex-row items-center justify-between mb-1.5">
                      <View className="flex-row items-center flex-1 mr-3">
                        <View
                          className="h-6 w-6 rounded-full items-center justify-center mr-2.5"
                          style={{ backgroundColor: i === 0 ? colors.accent : colors.soft }}
                        >
                          <Text
                            className="font-extrabold text-[11px]"
                            style={{ color: i === 0 ? '#FFFFFF' : colors.muted }}
                          >
                            {i + 1}
                          </Text>
                        </View>
                        <Text
                          className="font-bold text-[14px] flex-1"
                          style={{ color: colors.text }}
                          numberOfLines={1}
                        >
                          {b.name}
                        </Text>
                      </View>
                      <Text className="font-extrabold text-[14px]" style={{ color: colors.text }}>
                        {formatINR(b.earnings)}
                      </Text>
                    </View>
                    <View className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: colors.track }}>
                      <View
                        className="h-full rounded-full"
                        style={{ width: `${Math.max(b.ratio * 100, 4)}%`, backgroundColor: colors.accent }}
                      />
                    </View>
                    <Text className="text-[11px] mt-1" style={{ color: colors.muted }}>
                      {b.count} {b.count === 1 ? 'service' : 'services'}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>

      {renderPicker(
        monthModal,
        () => setMonthModal(false),
        'Select Month',
        monthOptions,
        selectedMonth,
        setSelectedMonth
      )}
      {renderPicker(
        yearModal,
        () => setYearModal(false),
        'Select Year',
        yearOptions.map((y) => ({ key: y.key, label: `Year ${y.key}`, total: y.total })),
        selectedYear,
        setSelectedYear
      )}
    </SafeAreaView>
  );
}