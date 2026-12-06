import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { useFocusEffect } from 'expo-router';
import { cardShadow, formatINR, parsePrice, usePortalColors } from '@/lib/portalTheme';

/* ------------------------------------------------------------------ */
/* Config + types                                                      */
/* ------------------------------------------------------------------ */

const TIMEFRAMES = ['Daily', 'Weekly', 'Monthly', 'Yearly'] as const;
type Timeframe = (typeof TIMEFRAMES)[number];

type Order = {
  id: string;
  customer: string;
  service: string;
  date: Date;
  amount: number;
};

type Option = { key: string; label: string; total: number };

const MONTHS_BACK = 12;
const YEARS_BACK = 4;
const CLOCK_CHECK_MS = 60 * 1000; // check once a minute whether the day has changed
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, '0');
const monthKey = (y: number, m: number) => `${y}-${pad(m + 1)}`;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d: Date) => {
  const s = startOfDay(d);
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7)); // Monday first
  return s;
};

const formatDate = (d: Date) =>
  d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const MONTH_INDEX: Record<string, number> = Object.fromEntries(
  MONTH_NAMES.map((n, i) => [n.slice(0, 3).toLowerCase(), i])
);

/*
 * Reads the booking's day. Understands what the app saves now (2026-10-03) and the
 * friendlier formats older bookings may have ("Fri, Oct 03, 2026", "3 Oct 2026",
 * "03/10/2026"). If nothing can be read it uses the day the booking was created,
 * and returns null when even that is missing, so a booking can never silently
 * turn into "today".
 */
const parseDate = (b: any): Date | null => {
  const created = b.created_at ? new Date(b.created_at) : null;
  const createdOk = !!created && !isNaN(created.getTime());
  const fallbackYear = createdOk ? created!.getFullYear() : new Date().getFullYear();
  const raw = String(b.date ?? '').trim();

  // 2026-10-03
  let m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));

  // "Fri, Oct 03, 2026", "Oct 3", "October 3rd, 2026"
  m = raw.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
  if (m && MONTH_INDEX[m[1].slice(0, 3).toLowerCase()] !== undefined) {
    return new Date(
      m[3] ? parseInt(m[3], 10) : fallbackYear,
      MONTH_INDEX[m[1].slice(0, 3).toLowerCase()],
      parseInt(m[2], 10)
    );
  }

  // "3 Oct 2026"
  m = raw.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s*(\d{4})?/);
  if (m && MONTH_INDEX[m[2].slice(0, 3).toLowerCase()] !== undefined) {
    return new Date(
      m[3] ? parseInt(m[3], 10) : fallbackYear,
      MONTH_INDEX[m[2].slice(0, 3).toLowerCase()],
      parseInt(m[1], 10)
    );
  }

  // 03/10/2026 (day first)
  m = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (m) return new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));

  return createdOk ? startOfDay(created!) : null;
};

const serviceNames = (b: any) => {
  if (b.service_name) return b.service_name as string;
  if (Array.isArray(b.services) && b.services.length) {
    return b.services.map((s: any) => s.name).filter(Boolean).join(', ') || 'Grooming Service';
  }
  return 'Grooming Service';
};

const toOrder = (b: any): Order | null => {
  const date = parseDate(b);
  if (!date) {
    if (__DEV__) {
      console.log('Skipping a booking with an unreadable date:', b.id, b.date);
    }
    return null;
  }
  return {
    id: String(b.id),
    customer: b.customer_name || 'Client',
    service: serviceNames(b),
    date,
    amount: parsePrice(b.total_price),
  };
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function EmployeeAnalyticsScreen() {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { user } = useAuth();
  const colors = usePortalColors();

  /*
   * "now" used to be created once when the screen first opened, so Daily,
   * Weekly and the default month stayed stuck on the day the app was opened.
   * It is now state that moves forward whenever the real day changes.
   */
  const [now, setNow] = useState(() => new Date());

  const refreshNow = useCallback(() => {
    setNow((prev) => {
      const current = new Date();
      return startOfDay(current).getTime() === startOfDay(prev).getTime() ? prev : current;
    });
  }, []);

  const [timeframe, setTimeframe] = useState<Timeframe>('Monthly');

  // null = "follow the current month / year"; a value = the user picked one
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [pickedYear, setPickedYear] = useState<string | null>(null);
  const selectedMonth = pickedMonth ?? monthKey(now.getFullYear(), now.getMonth());
  const selectedYear = pickedYear ?? String(now.getFullYear());

  const [monthModal, setMonthModal] = useState(false);
  const [yearModal, setYearModal] = useState(false);
  const [viewAllModal, setViewAllModal] = useState(false);

  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* ---- data ---- */
  const load = useCallback(
    async (isPull = false) => {
      if (isPull) setRefreshing(true);
      setError(null);
      refreshNow();
      try {
        const {
          data: { user: authUser },
        } = await supabase.auth.getUser();
        if (!authUser) {
          setOrders([]);
          return;
        }

        // this barber's row -> their completed bookings
        const { data: barber, error: barberError } = await supabase
          .from('barbers')
          .select('id')
          .eq('user_id', authUser.id)
          .maybeSingle();
        if (barberError) throw barberError;
        if (!barber) {
          setOrders([]);
          return;
        }

        let { data, error: bookingsError } = await supabase
          .from('bookings')
          .select('id, date, status, total_price, customer_name, service_name, services, created_at')
          .eq('barber_id', barber.id)
          .eq('status', 'completed')
          .limit(5000);

        if (bookingsError) {
          if (__DEV__) {
            console.log('Analytics custom columns query note, falling back to select(*):', bookingsError.message);
          }
          const fallback = await supabase
            .from('bookings')
            .select('*')
            .eq('barber_id', barber.id)
            .eq('status', 'completed')
            .limit(5000);
          data = fallback.data;
        }

        if (__DEV__) {
          console.log(
            '[analytics] completed bookings:',
            (data ?? []).map((b: any) => ({ id: b.id, rawDate: b.date, price: b.total_price }))
          );
        }
        setOrders((data ?? []).map(toOrder).filter((o): o is Order => o !== null));
      } catch (e: any) {
        if (__DEV__) {
          console.log('Error loading barber analytics:', e);
        }
        setError(e?.message ?? 'Could not load your earnings.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [refreshNow]
  );

  // refetch every time the tab comes into focus, so new completions and a new day show up
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // keep "today" correct while the app is open or after it comes back from the background
  useEffect(() => {
    const timer = setInterval(refreshNow, CLOCK_CHECK_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshNow();
        load();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [refreshNow, load]);

  /* ---- pickers, with earnings per option ---- */
  const monthOptions: Option[] = useMemo(
    () =>
      Array.from({ length: MONTHS_BACK }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = monthKey(d.getFullYear(), d.getMonth());
        return {
          key,
          label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`,
          total: orders
            .filter((o) => monthKey(o.date.getFullYear(), o.date.getMonth()) === key)
            .reduce((s, o) => s + o.amount, 0),
        };
      }),
    [now, orders]
  );

  const yearOptions: Option[] = useMemo(
    () =>
      Array.from({ length: YEARS_BACK }, (_, i) => {
        const y = String(now.getFullYear() - i);
        return {
          key: y,
          label: `Year ${y}`,
          total: orders.filter((o) => String(o.date.getFullYear()) === y).reduce((s, o) => s + o.amount, 0),
        };
      }),
    [now, orders]
  );

  const monthLabel = useMemo(() => {
    const [y, m] = selectedMonth.split('-');
    return `${MONTH_NAMES[parseInt(m, 10) - 1]} ${y}`;
  }, [selectedMonth]);

  /* ---- selected period ---- */
  const periodLabel = useMemo(() => {
    if (timeframe === 'Daily') return `Today, ${formatDate(now)}`;
    if (timeframe === 'Weekly') {
      const start = startOfWeek(now);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      const f = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      return `${f(start)} – ${f(end)}`;
    }
    if (timeframe === 'Monthly') return monthLabel;
    return `Year ${selectedYear}`;
  }, [timeframe, selectedYear, monthLabel, now]);

  const periodOrders = useMemo(() => {
    const todayStart = startOfDay(now).getTime();
    const weekStart = startOfWeek(now).getTime();
    const weekEnd = weekStart + 7 * 24 * 60 * 60 * 1000;

    return orders
      .filter((o) => {
        const t = o.date;
        if (timeframe === 'Daily') return startOfDay(t).getTime() === todayStart;
        if (timeframe === 'Weekly') return t.getTime() >= weekStart && t.getTime() < weekEnd;
        if (timeframe === 'Monthly') return monthKey(t.getFullYear(), t.getMonth()) === selectedMonth;
        return String(t.getFullYear()) === selectedYear;
      })
      .sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [orders, timeframe, selectedMonth, selectedYear, now]);

  const totalIncome = periodOrders.reduce((s, o) => s + o.amount, 0);
  const avgPerService = periodOrders.length ? totalIncome / periodOrders.length : 0;
  const barberName = user?.fullName || 'Barber';

  /* ---------------------------------------------------------------- */
  /* Render helpers                                                    */
  /* ---------------------------------------------------------------- */

  const renderOrderRow = (order: Order, last: boolean) => (
    <View
      key={order.id}
      className="flex-row items-center justify-between py-3"
      style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border }}
    >
      <View className="flex-row items-center flex-1 mr-3">
        <View
          className="h-10 w-10 rounded-full items-center justify-center mr-3"
          style={{ backgroundColor: colors.pink }}
        >
          <Feather name="check" size={16} color={colors.accent} />
        </View>
        <View className="flex-1">
          <Text className="font-bold text-[14px]" style={{ color: colors.text }} numberOfLines={1}>
            {order.customer}
          </Text>
          <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
            {order.service} • {formatDate(order.date)}
          </Text>
        </View>
      </View>
      <Text className="font-black text-[15px]" style={{ color: colors.accent }}>
        +{formatINR(order.amount)}
      </Text>
    </View>
  );

  const renderPicker = (
    visible: boolean,
    onClose: () => void,
    title: string,
    options: Option[],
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
                  <Text className="font-extrabold text-[14px]" style={{ color: on ? '#FFFFFF' : colors.accent }}>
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

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-center justify-between mb-4">
          <View className="flex-1 mr-3">
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              My Earnings
            </Text>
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
                <Text className="font-bold text-[12px]" style={{ color: on ? colors.text : colors.muted }}>
                  {tf}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* month / year selector */}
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
                  {timeframe === 'Monthly' ? monthLabel : selectedYear}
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
            onRefresh={() => load(true)}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 60 }}
      >
        {loading ? (
          <View className="py-20 items-center">
            <ActivityIndicator color={colors.accent} />
            <Text className="text-[13px] mt-3" style={{ color: colors.muted }}>
              Crunching your numbers...
            </Text>
          </View>
        ) : error ? (
          <View className="rounded-2xl p-5 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <Feather name="wifi-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load earnings
            </Text>
            <Text className="text-[12px] text-center mt-1" style={{ color: colors.muted }}>
              {error}
            </Text>
            <Pressable
              onPress={() => load(true)}
              className="rounded-full px-5 py-2.5 mt-4"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-bold text-[12px]">Try again</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* MAIN INCOME CARD */}
            <View className="rounded-[32px] p-6 mb-4 overflow-hidden" style={{ backgroundColor: colors.accent }}>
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

              <Text
                className="text-[11px] font-bold tracking-wider mb-2"
                style={{ color: 'rgba(255,255,255,0.8)' }}
                numberOfLines={1}
              >
                {timeframe.toUpperCase()} INCOME • {periodLabel.toUpperCase()}
              </Text>

              <Text className="text-white font-black text-[40px] tracking-tight mb-4">
                {formatINR(totalIncome)}
              </Text>

              <View
                className="flex-row pt-4"
                style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)' }}
              >
                <View className="flex-1">
                  <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                    COMPLETED
                  </Text>
                  <Text className="text-white font-extrabold text-[15px] mt-0.5">
                    {periodOrders.length} {periodOrders.length === 1 ? 'service' : 'services'}
                  </Text>
                </View>
                <View style={{ width: 1, backgroundColor: 'rgba(255,255,255,0.2)' }} />
                <View className="flex-1 pl-4">
                  <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                    AVG. PER SERVICE
                  </Text>
                  <Text className="text-white font-extrabold text-[15px] mt-0.5" numberOfLines={1}>
                    {formatINR(avgPerService)}
                  </Text>
                </View>
              </View>
            </View>

            {/* COMPLETED ORDERS HISTORY */}
            <View className="rounded-[28px] p-5" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View className="flex-row items-center justify-between mb-2">
                <View className="flex-row items-center flex-1 mr-2">
                  <View
                    className="h-9 w-9 rounded-xl items-center justify-center mr-3"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Feather name="check-circle" size={16} color={colors.accent} />
                  </View>
                  <Text className="font-extrabold text-[16px]" style={{ color: colors.text }}>
                    Completed Orders
                  </Text>
                </View>
                {periodOrders.length > 3 ? (
                  <Pressable onPress={() => setViewAllModal(true)} hitSlop={8}>
                    <Text className="font-extrabold text-[12px]" style={{ color: colors.accent }}>
                      View all
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              {periodOrders.length === 0 ? (
                <Text className="text-[13px] py-4" style={{ color: colors.muted }}>
                  No completed orders for {periodLabel.toLowerCase()}.
                </Text>
              ) : (
                <View className="mt-2" style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
                  {periodOrders
                    .slice(0, 3)
                    .map((o, i, arr) => renderOrderRow(o, i === arr.length - 1))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {renderPicker(monthModal, () => setMonthModal(false), 'Select Month', monthOptions, selectedMonth, setPickedMonth)}
      {renderPicker(yearModal, () => setYearModal(false), 'Select Year', yearOptions, selectedYear, setPickedYear)}

      {/* VIEW ALL MODAL */}
      <Modal visible={viewAllModal} transparent animationType="slide" onRequestClose={() => setViewAllModal(false)}>
        <View className="flex-1 justify-end">
          <Pressable onPress={() => setViewAllModal(false)} className="absolute inset-0 bg-black/50" />
          <View className="rounded-t-[32px] p-6 pb-8" style={{ backgroundColor: colors.card, maxHeight: '85%' }}>
            <View className="flex-row items-center justify-between mb-4">
              <View>
                <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
                  All Completed Orders
                </Text>
                <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                  {periodOrders.length} orders • {periodLabel}
                </Text>
              </View>
              <Pressable
                onPress={() => setViewAllModal(false)}
                className="h-9 w-9 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="x" size={18} color={colors.text} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {periodOrders.map((o, i) => renderOrderRow(o, i === periodOrders.length - 1))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}