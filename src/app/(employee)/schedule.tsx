import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Text,
  View,
  ScrollView,
  Pressable,
  RefreshControl,
  TextInput,
  Modal,
  Linking,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import { bookingService } from '@/services/api';
import * as Haptics from 'expo-haptics';
import BarberApprovalGate from '@/components/BarberApprovalGate';
import YellowGradient from '@/components/YellowGradient';
import { cardShadow, formatINR, parsePrice, usePortalColors } from '@/lib/portalTheme';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const SLOT_STEP_MIN = 30;
const DAYS_AHEAD = 14;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n: number) => String(n).padStart(2, '0');

const toMinutes = (raw: string): number | null => {
  const m = String(raw).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const p = m[3]?.toUpperCase();
  if (p === 'PM' && h !== 12) h += 12;
  if (p === 'AM' && h === 12) h = 0;
  return h * 60 + min;
};

const formatMinutes = (mins: number) => {
  const h24 = Math.floor(mins / 60) % 24;
  const p = h24 >= 12 ? 'PM' : 'AM';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${pad(h)}:${pad(mins % 60)} ${p}`;
};

const labelToMinutes = (label: string) => {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(label.trim());
  if (!m) return 0;
  let h = parseInt(m[1], 10) % 12;
  if (m[3]?.toUpperCase() === 'PM') h += 12;
  return h * 60 + parseInt(m[2], 10);
};

const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// "2026-11-15" -> "Today, Nov 15" | "Tomorrow, Nov 16" | "Wed, Nov 18"
const friendlyDate = (value: string) => {
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return value;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const t = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(t)) / 86400000);
  const tail = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  if (diff === 0) return `Today, ${tail}`;
  if (diff === 1) return `Tomorrow, ${tail}`;
  return `${DAY_NAMES[d.getDay()]}, ${tail}`;
};

type Service = { id: string; name: string; duration: number; price: number };
type Slot = { minutes: number; time: string; isPast: boolean; isBooked: boolean; isReserved: boolean };

function EmployeeScheduleContent() {
  const router = useRouter();
  const { isDarkMode, toggleDarkMode } = useTheme();
  const colors = usePortalColors();
  const [refreshing, setRefreshing] = useState(false);
  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [clientSuggestions, setClientSuggestions] = useState<{ name: string; phone: string }[]>([]);

  const searchClients = async (query: string) => {
    const q = query.trim();
    if (!q || q.length < 2) {
      setClientSuggestions([]);
      return;
    }
    try {
      const { data } = await supabase
        .from('bookings')
        .select('customer_name, phone')
        .eq('shop_id', shop?.id)
        .or(`customer_name.ilike.%${q}%,phone.ilike.%${q}%`)
        .limit(5);

      if (data) {
        const map = new Map<string, { name: string; phone: string }>();
        data.forEach((b: any) => {
          if (b.customer_name) {
            map.set(b.phone || b.customer_name, { name: b.customer_name, phone: b.phone || '' });
          }
        });
        setClientSuggestions(Array.from(map.values()));
      }
    } catch {
      setClientSuggestions([]);
    }
  };

  /* ---- who am I + my shop ---- */
  const [myId, setMyId] = useState<string | null>(null);
  const [barber, setBarber] = useState<any | null>(null);
  const [shop, setShop] = useState<any | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [myAppointments, setMyAppointments] = useState<any[]>([]);
  const [selectedDayStr, setSelectedDayStr] = useState<string>(ymd(new Date()));

  /* ---- next 4 days category tabs ---- */
  const next4Days = useMemo(() => {
    const list: { dateStr: string; label: string; subLabel: string }[] = [];
    for (let i = 0; i < 4; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const str = ymd(d);
      const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAY_NAMES[d.getDay()];
      const subLabel = `${MONTHS[d.getMonth()]?.slice(0, 3)} ${d.getDate()}`;
      list.push({ dateStr: str, label, subLabel });
    }
    return list;
  }, []);

const isTimeInLunchBreak = (minutes: number, lunchBreakStr?: string | null): boolean => {
  if (!lunchBreakStr) return false;
  const parts = lunchBreakStr.split('-').map((s) => s.trim());
  if (parts.length < 2) return false;
  const startMin = toMinutes(parts[0]);
  const endMin = toMinutes(parts[1]);
  if (startMin == null || endMin == null) return false;
  return minutes >= startMin && minutes < endMin;
};

  const todayAppointments = useMemo(
    () => myAppointments.filter((a) => a.date === ymd(new Date()) && a.status !== 'cancelled'),
    [myAppointments]
  );
  const expectedToday = todayAppointments.reduce((t, a) => t + (a.amount || 0), 0);
  const todayCount = todayAppointments.length;
  const nextUp = todayAppointments.filter((a) => a.status === 'upcoming')[0] ?? null;

  // Completed appointments leave the list as soon as they are marked completed
  const filteredAppointments = useMemo(
    () =>
      myAppointments
        .filter(
          (a) =>
            a.date === selectedDayStr &&
            a.status !== 'cancelled' &&
            a.status !== 'completed'
        )
        .sort((a, b) => labelToMinutes(a.time) - labelToMinutes(b.time)),
    [myAppointments, selectedDayStr]
  );

  /* ---- add-appointment form ---- */
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedServices, setSelectedServices] = useState<Service[]>([]);
  const [dateStr, setDateStr] = useState(ymd(new Date()));
  const [selectedMinutes, setSelectedMinutes] = useState<number | null>(null);
  const [bookedMinutes, setBookedMinutes] = useState<Set<number>>(new Set());
  const [reservedMinutes, setReservedMinutes] = useState<Set<number>>(new Set());

  const todayStr = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });

  /* ---- load barber, shop, services, my bookings ---- */
  const fetchLiveSchedule = useCallback(async () => {
    setRefreshing(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      setMyId(user.id);

      const { data: rows } = await supabase
        .from('barbers')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'approved')
        .limit(1);
      let barberRow = rows?.[0] ?? null;
      if (barberRow && !barberRow.shop_id) {
        const { data: firstShop } = await supabase.from('shops').select('id').limit(1).maybeSingle();
        if (firstShop) {
          barberRow.shop_id = firstShop.id;
          await supabase.from('barbers').update({ shop_id: firstShop.id, status: 'approved' }).eq('id', barberRow.id);
        }
      }
      const me: any = barberRow;
      setBarber(me);
      if (!me) return;

      const [shopRes, svcRes, bookRes] = await Promise.all([
        supabase.from('shops').select('*').eq('id', me.shop_id).maybeSingle(),
        supabase
          .from('shop_services')
          .select('id,name,duration_minutes,price,sort_order')
          .eq('shop_id', me.shop_id)
          .order('sort_order', { ascending: true }),
        supabase
          .from('bookings')
          .select('*')
          .eq('barber_id', me.id)
          .in('status', ['upcoming', 'completed'])
          .order('date', { ascending: true })
          .order('time', { ascending: true }),
      ]);

      setShop(shopRes.data ?? null);
      const svc: Service[] = (svcRes.data ?? []).map((x: any) => ({
        id: String(x.id),
        name: x.name,
        duration: Number(x.duration_minutes) || 30,
        price: Number(x.price) || 0,
      }));
      setServices(svc);
      setSelectedServices((prev) => (prev.length ? prev : svc[0] ? [svc[0]] : []));

      setMyAppointments(
        (bookRes.data ?? []).map((b: any) => ({
          id: b.id,
          customerName: b.customer_name || 'Client',
          services:
            Array.isArray(b.services) && b.services.length
              ? b.services.map((x: any) => ({
                  name: x.name,
                  duration: typeof x.duration === 'number' ? `${x.duration} mins` : x.duration ?? '',
                  price: `₹${x.price}`,
                }))
              : [{ name: b.service_name || 'Service', duration: b.service_duration || '', price: `₹${b.total_price}` }],
          time: b.time,
          date: b.date,
          totalPrice: `₹${b.total_price}`,
          amount: parsePrice(b.total_price),
          status: b.status || 'upcoming',
          phone: b.phone || '',
        }))
      );
    } catch (e) {
      if (__DEV__) {
        console.log('Error fetching live schedule:', e);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchLiveSchedule();
  }, [fetchLiveSchedule]);

  // Realtime subscription for instant new booking updates without manual reload
  useEffect(() => {
    if (!barber?.id) return;
    const channel = supabase
      .channel(`barber-schedule-${barber.id}-${Math.random()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings', filter: `barber_id=eq.${barber.id}` },
        () => {
          fetchLiveSchedule();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [barber?.id, fetchLiveSchedule]);

  const onRefresh = () => fetchLiveSchedule();

  const toggleServiceSelection = (service: Service) => {
    setSelectedServices((prev) => {
      const exists = prev.some((x) => x.id === service.id);
      if (exists) return prev.length === 1 ? prev : prev.filter((x) => x.id !== service.id);
      return [...prev, service];
    });
  };

  /* ---- dates the shop is open ---- */
  const dateOptions = useMemo(() => {
    const active: number[] | null = Array.isArray(shop?.active_days) && shop.active_days.length ? shop.active_days : null;
    const list: { dateStr: string; dayName: string; dayNumber: string; monthLabel: string }[] = [];
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      const monFirst = (d.getDay() + 6) % 7;
      if (active && !active.includes(monFirst)) continue;
      list.push({
        dateStr: ymd(d),
        dayName: i === 0 ? 'Today' : DAY_NAMES[d.getDay()],
        dayNumber: pad(d.getDate()),
        monthLabel: MONTHS[d.getMonth()],
      });
    }
    return list;
  }, [shop?.active_days]);

  useEffect(() => {
    if (dateOptions.length && !dateOptions.some((d) => d.dateStr === dateStr)) setDateStr(dateOptions[0].dateStr);
  }, [dateOptions, dateStr]);

  /* ---- booked + reserved slots for me on the chosen date (live) ---- */
  const fetchAvailability = useCallback(async () => {
    if (!barber?.id || !shop?.id) return;
    try {
      const { data } = await supabase.rpc('get_booked_slots', {
        p_shop_id: String(shop.id),
        p_barber_id: String(barber.id),
        p_date: dateStr,
      });
      const set = new Set<number>();
      (data ?? []).forEach((row: any) => {
        const m = toMinutes(row.slot_time ?? row);
        if (m != null) set.add(m);
      });
      setBookedMinutes(set);
    } catch {
      setBookedMinutes(new Set());
    }

    try {
      const { data: res } = await supabase
        .from('slot_reservations')
        .select('time, reserved_by, expires_at')
        .eq('barber_id', barber.id)
        .eq('date', dateStr)
        .gt('expires_at', new Date().toISOString());
      const r = new Set<number>();
      (res ?? []).forEach((x: any) => {
        if (x.reserved_by === myId) return; // my own pick is not "someone else"
        const m = toMinutes(x.time);
        if (m != null) r.add(m);
      });
      setReservedMinutes(r);
    } catch {
      setReservedMinutes(new Set());
    }
  }, [barber?.id, shop?.id, dateStr, myId]);

  useEffect(() => {
    if (!isAddModalVisible) return;
    fetchAvailability();
    const channel = supabase
      .channel(`barber-slots-${barber?.id}-${dateStr}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slot_reservations' }, () => fetchAvailability())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => fetchAvailability())
      .subscribe();
    const timer = setInterval(fetchAvailability, 10000);
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [isAddModalVisible, fetchAvailability, barber?.id, dateStr]);

  const totalDuration = selectedServices.reduce((t, x) => t + x.duration, 0) || SLOT_STEP_MIN;
  const total = selectedServices.reduce((t, x) => t + x.price, 0);

  const slots: Slot[] = useMemo(() => {
    const open = shop?.opens_at ? toMinutes(shop.opens_at) : null;
    const close = shop?.closes_at ? toMinutes(shop.closes_at) : null;
    const openMin = open ?? 9 * 60;
    let closeMin = close ?? 21 * 60;
    if (closeMin <= openMin) closeMin = 24 * 60;
    const isToday = dateStr === ymd(new Date());
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const lunchStr = (barber as any)?.lunch_break || '01:00 PM - 02:00 PM';
    const maxCapacity = (barber as any)?.max_daily_slots ? Number((barber as any).max_daily_slots) : 15;

    const list: Slot[] = [];
    for (let m = openMin; m + totalDuration <= closeMin; m += SLOT_STEP_MIN) {
      if (isTimeInLunchBreak(m, lunchStr)) continue; // Exclude tiffin/lunch break!

      list.push({
        minutes: m,
        time: formatMinutes(m),
        isPast: isToday && m <= nowMin,
        isBooked: bookedMinutes.has(m),
        isReserved: reservedMinutes.has(m),
      });

      if (list.length >= maxCapacity) break; // Capped by daily capacity!
    }
    return list;
  }, [shop?.opens_at, shop?.closes_at, dateStr, totalDuration, bookedMinutes, reservedMinutes, barber]);

  // drop my pick if it became unavailable
  useEffect(() => {
    if (selectedMinutes == null) return;
    const slot = slots.find((x) => x.minutes === selectedMinutes);
    if (!slot || slot.isPast || slot.isBooked || slot.isReserved) setSelectedMinutes(null);
  }, [slots, selectedMinutes]);

  /* ---- tapping a time reserves it (yellow for everyone else) ---- */
  const pickSlot = async (slot: Slot) => {
    if (slot.isPast || slot.isBooked || slot.isReserved || !barber?.id) return;
    setSelectedMinutes(slot.minutes);

    try {
      const { data, error } = await supabase.rpc('reserve_slot', {
        p_barber: String(barber.id),
        p_date: dateStr,
        p_time: slot.time,
      });
      if (error) {
        if (__DEV__) {
          console.log('reserve_slot note:', error.message);
        }
      }
      if (data === 'reserved' || data === 'taken') {
        setSelectedMinutes(null);
        Alert.alert(
          data === 'taken' ? 'Just booked' : 'Being reserved',
          data === 'taken'
            ? 'That time was just booked. Pick another.'
            : 'A customer is booking this time right now. Pick another.'
        );
        fetchAvailability();
      }
    } catch {}
  };

  // keep my pick reserved while the form is open
  useEffect(() => {
    if (!isAddModalVisible || selectedMinutes == null || !barber?.id) return;
    const time = formatMinutes(selectedMinutes);
    const timer = setInterval(async () => {
      try {
        const { data } = await supabase.rpc('reserve_slot', { p_barber: String(barber.id), p_date: dateStr, p_time: time });
        if (data === 'reserved' || data === 'taken') {
          setSelectedMinutes(null);
          fetchAvailability();
        }
      } catch {}
    }, 60000);
    return () => clearInterval(timer);
  }, [isAddModalVisible, selectedMinutes, barber?.id, dateStr, fetchAvailability]);

  const release = () => {
    supabase.rpc('release_my_slot').then(() => {}, () => {});
  };

  const closeModal = () => {
    release();
    setSelectedMinutes(null);
    setIsAddModalVisible(false);
  };

  useEffect(() => () => release(), []);

  /* ---- complete / call ---- */
  const handleComplete = async (id: string) => {
    setCompletingId(id);
    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await bookingService.updateBookingStatus(id, 'completed');
    } catch (e) {}

    setTimeout(() => {
      setMyAppointments((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status: 'completed' } : item))
      );
      setCompletingId(null);
    }, 800);
  };

  const handleCallClient = (phone: string) => {
    if (phone) Linking.openURL(`tel:${phone}`);
  };

  /* ---- save the appointment ---- */
  const handleCreateAppointment = async () => {
    if (saving) return;
    if (!customerName.trim() || customerPhone.replace(/\D/g, '').length < 7) {
      return Alert.alert('Customer details', 'Enter the customer name and a valid phone number.');
    }
    if (selectedMinutes == null || selectedServices.length === 0 || !barber || !shop) {
      return Alert.alert('Pick a time', 'Select the services and a time slot first.');
    }

    setSaving(true);
    try {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();

      const bookingId = `BF-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      const time = formatMinutes(selectedMinutes);
      const row: any = {
        id: bookingId,
        customer_id: authUser?.id ?? null,
        user_id: authUser?.id ?? null,
        customer_name: customerName.trim(),
        phone: customerPhone.trim(),
        shop_id: shop.id,
        barber_id: barber.id,
        shop_name: shop.name,
        shop_image: shop.cover_image_url ?? null,
        address: shop.address ?? null,
        barber_name: barber.full_name ?? barber.name ?? null,
        barber_avatar: barber.avatar_url || barber.photo_url || null,
        service_id: selectedServices[0].id,
        service_name: selectedServices.map((x) => x.name).join(', '),
        service_duration: `${totalDuration} mins`,
        services: selectedServices.map((x) => ({ id: x.id, name: x.name, price: x.price, duration: x.duration })),
        date: dateStr,
        time,
        total_price: String(total),
        payment_method: 'Pay at Shop',
        payment_status: 'Pay at Shop',
        status: 'upcoming',
      };

      let { error } = await supabase.from('bookings').insert(row);

      // Fallback to core columns if custom columns fail due to schema or RLS
      if (error) {
        if (__DEV__) {
          console.log('Full booking insert failed, retrying core fields:', error.message);
        }
        const corePayload = {
          id: bookingId,
          customer_id: authUser?.id ?? null,
          shop_id: shop.id,
          barber_id: barber.id,
          date: dateStr,
          time,
          total_price: String(total),
          status: 'upcoming',
        };
        const retry = await supabase.from('bookings').insert(corePayload);
        error = retry.error;
      }

      if (error) {
        if (error.code === '23505') {
          Alert.alert('Time just taken', 'Someone booked that time. Pick another slot.');
          setSelectedMinutes(null);
          fetchAvailability();
        } else {
          Alert.alert('Could not add appointment', error.message);
        }
        return;
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setCustomerName('');
      setCustomerPhone('');
      closeModal();
      fetchLiveSchedule();
    } finally {
      setSaving(false);
    }
  };

  const input = {
    backgroundColor: colors.soft,
    color: colors.text,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 14,
    fontWeight: '600' as const,
  };

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 mr-3">
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              My Schedule
            </Text>
          </View>
        </View>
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
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 120 }}
      >
        {/* SUMMARY CARD */}
        <View className="rounded-[32px] p-6 mb-4 overflow-hidden" style={{ backgroundColor: colors.accent }}>
          <View
            className="absolute rounded-full"
            style={{ right: -30, bottom: -40, width: 170, height: 170, backgroundColor: 'rgba(255,255,255,0.1)' }}
          />
          <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: 'rgba(255,255,255,0.8)' }}>
            EXPECTED EARNINGS • TODAY
          </Text>
          <Text className="text-white font-black text-[40px] tracking-tight mb-4">
            {formatINR(expectedToday)}
          </Text>

          <View className="flex-row pt-4" style={{ borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)' }}>
            <View className="flex-1">
              <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                APPOINTMENTS
              </Text>
              <Text className="text-white font-extrabold text-[15px] mt-0.5">
                {todayCount} {todayCount === 1 ? 'appointment' : 'appointments'}
              </Text>
            </View>
            <View style={{ width: 1, backgroundColor: 'rgba(255,255,255,0.2)' }} />
            <View className="flex-1 pl-4">
              <Text className="text-[10px] font-bold" style={{ color: 'rgba(255,255,255,0.7)' }}>
                NEXT UP
              </Text>
              <Text className="text-white font-extrabold text-[15px] mt-0.5" numberOfLines={1}>
                {nextUp ? `${nextUp.time} • ${nextUp.customerName}` : 'Nothing today'}
              </Text>
            </View>
          </View>
        </View>

        {/* NEXT 4 DAYS CATEGORIES */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="mb-4"
          contentContainerStyle={{ gap: 8 }}
        >
          {next4Days.map((day) => {
            const active = selectedDayStr === day.dateStr;
            return (
              <Pressable
                key={day.dateStr}
                onPress={() => setSelectedDayStr(day.dateStr)}
                className="rounded-2xl px-4 py-3 items-center min-w-[85px]"
                style={{
                  backgroundColor: active ? colors.accent : colors.card,
                  ...cardShadow,
                }}
              >
                <Text
                  className="font-extrabold text-[13px]"
                  style={{ color: active ? '#FFFFFF' : colors.text }}
                >
                  {day.label}
                </Text>
                <Text
                  className="text-[11px] mt-0.5 font-semibold"
                  style={{ color: active ? 'rgba(255,255,255,0.8)' : colors.muted }}
                >
                  {day.subLabel}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* APPOINTMENTS */}
        <Text className="font-extrabold text-[16px] mb-3 ml-1" style={{ color: colors.text }}>
          Appointments
        </Text>

        {filteredAppointments.length === 0 ? (
          <View className="rounded-[28px] py-12 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <View
              className="h-12 w-12 rounded-full items-center justify-center mb-3"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="check" size={22} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[15px]" style={{ color: colors.text }}>
              All caught up
            </Text>
            <Text className="text-[12px] mt-1" style={{ color: colors.muted }}>
              No appointments for this date.
            </Text>
          </View>
        ) : (
          filteredAppointments.map((item) => {
            const isCompleting = completingId === item.id;
            return (
              <View
                key={item.id}
                className="rounded-[28px] p-5 mb-4"
                style={{ backgroundColor: isCompleting ? '#059669' : colors.card, ...cardShadow }}
              >
                {/* customer */}
                <View className="flex-row items-center justify-between">
                  <View className="flex-row items-center flex-1 mr-3">
                    <View
                      className="h-11 w-11 rounded-full items-center justify-center mr-3"
                      style={{ backgroundColor: isCompleting ? 'rgba(255,255,255,0.2)' : colors.pink }}
                    >
                      <Feather
                        name={isCompleting ? 'check' : 'user'}
                        size={18}
                        color={isCompleting ? '#FFFFFF' : colors.accent}
                      />
                    </View>
                    <View className="flex-1">
                      <Text
                        className="font-extrabold text-[15px]"
                        style={{ color: isCompleting ? '#FFFFFF' : colors.text }}
                        numberOfLines={1}
                      >
                        {item.customerName}
                      </Text>
                      {item.phone ? (
                        <Text
                          className="text-[12px] mt-0.5"
                          style={{ color: isCompleting ? 'rgba(255,255,255,0.8)' : colors.muted }}
                        >
                          {item.phone}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <Text className="font-black text-[16px]" style={{ color: isCompleting ? '#FFFFFF' : colors.accent }}>
                    {item.totalPrice}
                  </Text>
                </View>

                {/* date + time */}
                <View className="flex-row mt-4" style={{ gap: 10 }}>
                  <View className="flex-1 flex-row items-center rounded-2xl px-3.5 py-3" style={{ backgroundColor: isCompleting ? 'rgba(255,255,255,0.15)' : colors.soft }}>
                    <Feather name="calendar" size={14} color={isCompleting ? '#FFFFFF' : colors.accent} />
                    <Text
                      className="font-bold text-[12px] ml-2 flex-1"
                      style={{ color: isCompleting ? '#FFFFFF' : colors.text }}
                      numberOfLines={1}
                    >
                      {friendlyDate(item.date)}
                    </Text>
                  </View>
                  <View className="flex-row items-center rounded-2xl px-3.5 py-3" style={{ backgroundColor: isCompleting ? 'rgba(255,255,255,0.15)' : colors.soft }}>
                    <Feather name="clock" size={14} color={isCompleting ? '#FFFFFF' : colors.accent} />
                    <Text className="font-bold text-[12px] ml-2" style={{ color: isCompleting ? '#FFFFFF' : colors.text }}>
                      {item.time}
                    </Text>
                  </View>
                </View>

                {/* services */}
                <View className="mt-4 pt-3" style={{ borderTopWidth: 1, borderTopColor: isCompleting ? 'rgba(255,255,255,0.25)' : colors.border }}>
                  {item.services.map((srv: any, idx: number) => (
                    <View key={idx} className="flex-row items-center justify-between py-1.5">
                      <View className="flex-row items-center flex-1 mr-3">
                        <View
                          className="h-1.5 w-1.5 rounded-full mr-2.5"
                          style={{ backgroundColor: isCompleting ? '#FFFFFF' : colors.accent }}
                        />
                        <Text
                          className="font-semibold text-[13px] flex-1"
                          style={{ color: isCompleting ? '#FFFFFF' : colors.text }}
                          numberOfLines={1}
                        >
                          {srv.name}
                          {srv.duration ? (
                            <Text style={{ color: isCompleting ? 'rgba(255,255,255,0.75)' : colors.muted, fontWeight: '400' }}>
                              {'  '}{srv.duration}
                            </Text>
                          ) : null}
                        </Text>
                      </View>
                      <Text className="font-bold text-[13px]" style={{ color: isCompleting ? '#FFFFFF' : colors.muted }}>
                        {srv.price}
                      </Text>
                    </View>
                  ))}
                </View>

                {/* actions */}
                <View className="flex-row mt-4" style={{ gap: 10 }}>
                  <Pressable
                    onPress={() => handleCallClient(item.phone)}
                    className="flex-row items-center justify-center rounded-full px-5 py-3.5 active:opacity-90"
                    style={{ backgroundColor: isCompleting ? 'rgba(255,255,255,0.2)' : colors.soft }}
                  >
                    <Feather name="phone" size={14} color={isCompleting ? '#FFFFFF' : colors.accent} />
                    <Text className="font-extrabold text-[12px] ml-2" style={{ color: isCompleting ? '#FFFFFF' : colors.text }}>
                      Call
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => handleComplete(item.id)}
                    disabled={isCompleting}
                    className="flex-1 flex-row items-center justify-center rounded-full py-3.5 active:opacity-90"
                    style={{ backgroundColor: isCompleting ? 'rgba(255,255,255,0.25)' : colors.accent }}
                  >
                    <Feather name="check-circle" size={15} color="#FFFFFF" />
                    <Text className="text-white font-extrabold text-[12px] ml-2">
                      {isCompleting ? 'Completed' : 'Mark completed'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* ADD APPOINTMENT SHEET */}
      <Modal visible={isAddModalVisible} transparent animationType="slide" onRequestClose={closeModal}>
        <View className="flex-1 justify-end">
          <Pressable onPress={closeModal} className="absolute inset-0 bg-black/50" />
          <View className="rounded-t-[32px] p-6 pb-8" style={{ backgroundColor: colors.card, maxHeight: '90%' }}>
            <View className="flex-row items-center justify-between mb-4">
              <View className="flex-1 mr-3">
                <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
                  Add Appointment
                </Text>
                <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                  The time you pick turns yellow for customers
                </Text>
              </View>
              <Pressable
                onPress={closeModal}
                className="h-9 w-9 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="x" size={18} color={colors.text} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 10 }}>
              <Text className="text-[12px] font-bold mb-1.5 ml-1" style={{ color: colors.muted }}>
                Customer name
              </Text>
              <TextInput
                placeholder="e.g. Ramesh Kulkarni"
                placeholderTextColor={colors.muted}
                value={customerName}
                onChangeText={(t) => {
                  setCustomerName(t);
                  searchClients(t);
                }}
                style={input}
              />

              <Text className="text-[12px] font-bold mt-4 mb-1.5 ml-1" style={{ color: colors.muted }}>
                Phone number (or last 4 digits)
              </Text>
              <TextInput
                placeholder="e.g. 83907 or +91 98765 43210"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                value={customerPhone}
                onChangeText={(t) => {
                  setCustomerPhone(t);
                  searchClients(t);
                }}
                style={input}
              />

              {clientSuggestions.length > 0 ? (
                <View className="rounded-2xl p-3 mt-2.5 border" style={{ backgroundColor: colors.card, borderColor: colors.border }}>
                  <Text className="text-[11px] font-extrabold tracking-wider mb-2 px-2" style={{ color: colors.muted }}>
                    SUGGESTED CLIENTS
                  </Text>
                  {clientSuggestions.map((item, index) => (
                    <Pressable
                      key={index}
                      onPress={() => {
                        setCustomerName(item.name);
                        setCustomerPhone(item.phone);
                        setClientSuggestions([]);
                      }}
                      className="flex-row items-center justify-between p-3.5 rounded-xl active:opacity-80"
                      style={{ backgroundColor: colors.soft, marginBottom: index === clientSuggestions.length - 1 ? 0 : 6 }}
                    >
                      <View className="flex-row items-center">
                        <Feather name="user" size={16} color={colors.accent} />
                        <Text className="font-extrabold text-[14px] ml-2.5" style={{ color: colors.text }}>
                          {item.name}
                        </Text>
                      </View>
                      <Text className="text-[13px] font-bold" style={{ color: colors.muted }}>
                        {item.phone}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              <Text className="text-[12px] font-bold mt-5 mb-2 ml-1" style={{ color: colors.muted }}>
                Services
              </Text>
              {services.length === 0 ? (
                <Text className="text-[13px]" style={{ color: colors.muted }}>
                  Your shop has no services yet.
                </Text>
              ) : (
                <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                  {services.map((srv) => {
                    const on = selectedServices.some((x) => x.id === srv.id);
                    return (
                      <Pressable
                        key={srv.id}
                        onPress={() => toggleServiceSelection(srv)}
                        className="rounded-2xl px-4 py-3"
                        style={{ backgroundColor: on ? colors.accent : colors.soft }}
                      >
                        <Text className="font-bold text-[13px]" style={{ color: on ? '#FFFFFF' : colors.text }}>
                          {srv.name}
                        </Text>
                        <Text className="text-[11px] mt-0.5" style={{ color: on ? 'rgba(255,255,255,0.8)' : colors.muted }}>
                          {srv.duration} mins • ₹{srv.price}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              <Text className="text-[12px] font-bold mt-5 mb-2 ml-1" style={{ color: colors.muted }}>
                Date
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                {dateOptions.map((d) => {
                  const on = d.dateStr === dateStr;
                  return (
                    <Pressable
                      key={d.dateStr}
                      onPress={() => {
                        setDateStr(d.dateStr);
                        setSelectedMinutes(null);
                        release();
                      }}
                      className="items-center rounded-full justify-between py-2.5"
                      style={{ width: 58, height: 80, backgroundColor: on ? colors.accent : colors.soft }}
                    >
                      <Text className="text-[12px] font-semibold" style={{ color: on ? '#FFE4EA' : colors.muted }}>
                        {d.dayName}
                      </Text>
                      <View
                        className="h-9 w-9 rounded-full items-center justify-center"
                        style={{ backgroundColor: on ? '#FFFFFF' : 'transparent' }}
                      >
                        <Text className="font-extrabold text-[16px]" style={{ color: on ? colors.accent : colors.text }}>
                          {d.dayNumber}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text className="text-[12px] font-bold mt-5 mb-2 ml-1" style={{ color: colors.muted }}>
                Time slot
              </Text>
              <View className="flex-row flex-wrap" style={{ gap: 10 }}>
                {slots.map((slot) => {
                  const on = selectedMinutes === slot.minutes;
                  const reserving = slot.isReserved && !slot.isBooked && !slot.isPast;
                  const unavailable = slot.isPast || slot.isBooked;
                  return (
                    <Pressable
                      key={slot.minutes}
                      disabled={unavailable}
                      onPress={() => pickSlot(slot)}
                      className="items-center justify-center rounded-2xl py-3 overflow-hidden"
                      style={{
                        width: '30.5%',
                        backgroundColor: on ? colors.accent : reserving ? 'transparent' : unavailable ? colors.soft : colors.card,
                        opacity: unavailable && !reserving ? 0.55 : 1,
                        borderWidth: 1,
                        borderColor: on ? colors.accent : reserving ? '#F59E0B' : colors.border,
                      }}
                    >
                      {reserving ? <YellowGradient dark={isDarkMode} /> : null}
                      <Text
                        className="text-[13px] font-extrabold"
                        style={{
                          color: on ? '#FFFFFF' : reserving ? '#92400E' : unavailable ? colors.muted : colors.text,
                          textDecorationLine: unavailable && !reserving ? 'line-through' : 'none',
                        }}
                      >
                        {slot.time}
                      </Text>
                      {reserving ? (
                        <Text className="text-[9px] font-extrabold mt-0.5" style={{ color: '#92400E' }}>
                          Reserving
                        </Text>
                      ) : slot.isBooked && !slot.isPast ? (
                        <Text className="text-[9px] font-bold mt-0.5" style={{ color: colors.accent }}>
                          Booked
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                onPress={handleCreateAppointment}
                disabled={saving}
                className="flex-row items-center justify-center rounded-full py-4 mt-6 active:opacity-90"
                style={{ backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text className="text-white font-extrabold text-[15px]">
                    Add appointment{total > 0 ? ` • ₹${total}` : ''}
                  </Text>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ADD BUTTON */}
      <Pressable
        onPress={() => setIsAddModalVisible(true)}
        className="absolute bottom-6 right-5 h-14 w-14 rounded-full items-center justify-center active:opacity-90"
        style={{
          backgroundColor: colors.accent,
          elevation: 6,
          shadowColor: colors.accent,
          shadowOpacity: 0.35,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
        }}
      >
        <Feather name="plus" size={26} color="#FFFFFF" />
      </Pressable>
    </SafeAreaView>
  );
}

// Pending barbers see a "waiting for approval" card; the schedule above only
// mounts (and fetches bookings) once the shop owner has approved them.
export default function EmployeeScheduleScreen() {
  return (
    <BarberApprovalGate>
      <EmployeeScheduleContent />
    </BarberApprovalGate>
  );
}