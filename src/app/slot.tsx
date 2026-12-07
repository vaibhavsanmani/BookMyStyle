import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import YellowGradient from '@/components/YellowGradient';
import { reviewService } from '@/services/api';
import AsyncStorage from '@react-native-async-storage/async-storage';

/* ------------------------------------------------------------------ */
/* Config + types                                                      */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
const DAYS_AHEAD = 5;
const SLOT_STEP_MIN = 30;
const TABS = ['Booking', 'About', 'Reviews'] as const;
type Tab = (typeof TABS)[number];
type Colors = Record<string, string>;

// review picker (no typing needed: star + tags)
const RATING_LABELS = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
const TAGS_POSITIVE = ['Great haircut', 'Friendly barber', 'On time', 'Clean shop', 'Value for money', 'Relaxing'];
const TAGS_NEGATIVE = ['Long wait', 'Rushed service', 'Not what I asked', 'Unclean', 'Pricey', 'Rude staff'];

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

type Service = { id: string; name: string; duration: number; price: number };

type BarberOpt = {
  id: string;
  name: string;
  role: string;
  avatar: string | null;
  experience: string | null;
  specialties: string[];
  lunchBreak?: string | null;
  maxDailySlots?: number | null;
};

type DateOpt = {
  dateStr: string; // YYYY-MM-DD
  dayName: string;
  dayNumber: string;
  monthLabel: string; // e.g. "October 2026"
  fullDate: string; // e.g. "Mon, Oct 19, 2026"
  isOpen: boolean;
};

type Slot = {
  minutes: number;
  time: string; // "09:00 AM"
  isPast: boolean;
  isBooked: boolean;
  isReserved: boolean; // someone else is choosing this slot right now
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, '0');

// "HH:MM:SS" | "09:30 AM" | "9:30pm" -> minutes since midnight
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
  const m = mins % 60;
  const p = h24 >= 12 ? 'PM' : 'AM';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${pad(h)}:${pad(m)} ${p}`;
};

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const buildDates = (activeDays: number[] | null): DateOpt[] => {
  const list: DateOpt[] = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const weekdayMonFirst = (d.getDay() + 6) % 7; // Mon = 0 ... Sun = 6
    const dayName = DAY_NAMES[d.getDay()];
    const monthShort = MONTH_NAMES[d.getMonth()].slice(0, 3);
    list.push({
      dateStr: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      dayName,
      dayNumber: pad(d.getDate()),
      monthLabel: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`,
      fullDate: `${dayName}, ${monthShort} ${pad(d.getDate())}, ${d.getFullYear()}`,
      isOpen: !activeDays || activeDays.length === 0 || activeDays.includes(weekdayMonFirst),
    });
  }
  return list;
};

const isTimeInLunchBreak = (minutes: number, lunchBreakStr?: string | null): boolean => {
  if (!lunchBreakStr) return false;
  const parts = lunchBreakStr.split('-').map((s) => s.trim());
  if (parts.length < 2) return false;
  const startMin = toMinutes(parts[0]);
  const endMin = toMinutes(parts[1]);
  if (startMin == null || endMin == null) return false;
  return minutes >= startMin && minutes < endMin;
};

const getOpenStatus = (shop: any): { open: boolean; label: string } | null => {
  if (!shop?.opens_at || !shop?.closes_at) return null;
  const open = toMinutes(shop.opens_at);
  const close = toMinutes(shop.closes_at);
  if (open == null || close == null) return null;

  const now = new Date();
  const today = (now.getDay() + 6) % 7;
  const days: number[] = Array.isArray(shop.active_days) ? shop.active_days : [0, 1, 2, 3, 4, 5, 6];
  const cur = now.getHours() * 60 + now.getMinutes();

  if (!days.includes(today)) return { open: false, label: 'Closed today' };
  const isOpen = close > open ? cur >= open && cur < close : cur >= open || cur < close;
  if (isOpen) return { open: true, label: `Open · closes ${formatMinutes(close)}` };
  if (cur < open) return { open: false, label: `Opens ${formatMinutes(open)}` };
  return { open: false, label: 'Closed now' };
};

const normalizeType = (raw: any) => {
  const t = String(raw ?? '').toLowerCase();
  if (t.startsWith('wom') || t === 'female') return 'WOMEN';
  if (t.startsWith('men') || t === 'male') return 'MEN';
  return 'UNISEX';
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const experienceLabel = (e: string | null) =>
  e === '1-2' ? '1–2 years' : e === '3-5' ? '3–5 years' : e === '5+' ? '5+ years' : null;

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function BookSlotScreen() {
  /*
   * useRouter() gives this screen its own navigation context.
   * Do not use the global `router` object here.
   */
  const router = useRouter();
  const params = useLocalSearchParams();
  const { isDarkMode } = useTheme();
  const { width: screenWidth } = useWindowDimensions();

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

  const scrollViewRef = useRef<any>(null);

  const shopId = typeof params.shopId === 'string' ? params.shopId : '';
  const paramShopName = typeof params.shopName === 'string' ? params.shopName : 'Barber Shop';
  // services picked on Explore (comma separated ids), so they arrive already selected
  const paramServiceIds =
    typeof params.serviceIds === 'string' && params.serviceIds
      ? params.serviceIds
      : typeof params.serviceId === 'string'
        ? params.serviceId
        : '';

  /* ---- data ---- */
  const [shop, setShop] = useState<any | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [barbers, setBarbers] = useState<BarberOpt[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [reviewsList, setReviewsList] = useState<any[]>([]);
  const [bookedMinutes, setBookedMinutes] = useState<Set<number>>(new Set());
  const [reservedMinutes, setReservedMinutes] = useState<Set<number>>(new Set()); // reserved by other people
  const [myId, setMyId] = useState<string | null>(null);
  const [availabilityError, setAvailabilityError] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);

  /* ---- selections ---- */
  const [activeTab, setActiveTab] = useState<Tab>('Booking');
  const [selectedBarberId, setSelectedBarberId] = useState<string | null>(null);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  const [selectedMinutes, setSelectedMinutes] = useState<number | null>(null);

  const toggleServiceSelection = (service: Service) => {
    setSelectedServiceIds((prev) =>
      prev.includes(service.id) ? prev.filter((id) => id !== service.id) : [...prev, service.id]
    );
  };

  const selectedServices = useMemo(
    () => services.filter((s) => selectedServiceIds.includes(s.id)),
    [services, selectedServiceIds]
  );
  const subtotal = selectedServices.reduce((t, s) => t + s.price, 0);
  const totalDurationMin = selectedServices.reduce((t, s) => t + s.duration, 0) || SLOT_STEP_MIN;

  const [isLiked, setIsLiked] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);

  /* ---- write a review (stars + tags) ---- */
  const [myRating, setMyRating] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSent, setReviewSent] = useState(false);
  const [hasAlreadyReviewed, setHasAlreadyReviewed] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || reviewsList.length === 0) return;
        const found = reviewsList.some((r: any) => r.user_id === user.id || r.customer_id === user.id);
        setHasAlreadyReviewed(found);
      } catch {}
    })();
  }, [reviewsList]);

  const shopName = shop?.name ?? paramShopName;
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await loadShop();
    setIsRefreshing(false);
  };

  /* ---- load shop, services and barbers ---- */
  const loadShop = useCallback(async () => {
    let targetShopId = shopId;
    if (!targetShopId || typeof targetShopId !== 'string' || targetShopId.trim() === '') {
      try {
        const { data: firstShop } = await supabase.from('shops').select('id').limit(1).maybeSingle();
        if (firstShop) targetShopId = String(firstShop.id);
      } catch {}
    }

    if (!targetShopId) {
      setLoadError('No shop was selected. Open this from a shop card.');
      setIsLoading(false);
      return;
    }

    setLoadError(null);
    setIsLoading(true);
    try {
      const [shopRes, serviceRes, barberRes] = await Promise.all([
        supabase.from('shops').select('*').eq('id', targetShopId).maybeSingle(),
        supabase
          .from('shop_services')
          .select('id,name,duration_minutes,price,sort_order')
          .eq('shop_id', targetShopId)
          .order('sort_order', { ascending: true }),
        supabase
          .from('barbers')
          .select('id,full_name,name,title,role,photo_url,avatar_url,experience,specialties,status,lunch_break,max_daily_slots')
          .eq('shop_id', targetShopId)
          .eq('status', 'approved'),
      ]);

      if (shopRes.error) throw shopRes.error;
      const shopRow = shopRes.data;
      setShop(shopRow);

      // services
      const svc: Service[] = (serviceRes.data ?? []).map((s: any) => ({
        id: String(s.id),
        name: s.name,
        duration: Number(s.duration_minutes) || 30,
        price: Number(s.price) || 0,
      }));
      setServices(svc);
      setSelectedServiceIds((prev) => {
        if (prev.length > 0) return prev;
        const wanted = paramServiceIds.split(',').filter((id) => svc.some((x) => x.id === id));
        return wanted.length > 0 ? wanted : svc[0] ? [svc[0].id] : [];
      });

      // barbers (only authenticated barbers registered for this shop)
      let list: BarberOpt[] = await Promise.all(
        (barberRes.data ?? []).map(async (b: any) => {
          let av = b.photo_url || b.avatar_url || null;
          if (!av && b.id) {
            try {
              av = await AsyncStorage.getItem(`@barber_avatar_${b.id}`);
            } catch {}
          }
          if (!av && b.user_id) {
            try {
              av = await AsyncStorage.getItem(`@barber_avatar_${b.user_id}`);
            } catch {}
          }
          return {
            id: String(b.id),
            name: b.full_name || b.name || 'Barber',
            role: b.title || b.role || 'Specialist Barber',
            avatar: av,
            experience: b.experience ?? null,
            specialties: Array.isArray(b.specialties) ? b.specialties : [],
            lunchBreak: b.lunch_break ?? null,
            maxDailySlots: b.max_daily_slots ? Number(b.max_daily_slots) : null,
          };
        })
      );
      setBarbers(list);
      setSelectedBarberId((prev) => prev ?? list[0]?.id ?? null);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Slot screen load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load this shop.');
    } finally {
      setIsLoading(false);
    }
  }, [shopId, paramServiceIds]);

  useEffect(() => {
    loadShop();
  }, [loadShop]);

  /* ---- reviews ---- */
  const loadReviews = useCallback(async () => {
    try {
      const { data } = await reviewService.getReviews(String(shopId));
      setReviewsList(data ?? []);
    } catch {
      setReviewsList([]);
    }
  }, [shopId]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  /* ---- favorite state ---- */
  useEffect(() => {
    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user || !shopId) return;
        const { data } = await supabase
          .from('favorites')
          .select('shop_id')
          .eq('shop_id', shopId)
          .eq('user_id', user.id)
          .maybeSingle();
        setIsLiked(!!data);
      } catch {}
    })();
  }, [shopId]);

  const toggleFavorite = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      Alert.alert('Log in to save shops', 'Create an account or log in to keep your favorite shops.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Log in', onPress: () => router.push('/login') },
      ]);
      return;
    }

    const next = !isLiked;
    setIsLiked(next);
    const { error } = next
      ? await supabase.from('favorites').insert({ user_id: user.id, shop_id: shopId })
      : await supabase.from('favorites').delete().eq('user_id', user.id).eq('shop_id', shopId);

    if (error) {
      setIsLiked(!next);
      Alert.alert('Could not update favorites', error.message);
    }
  };

  const shareShop = async () => {
    try {
      await Share.share({
        message: `${shopName}${shop?.address ? ` - ${shop.address}` : ''}\nBook your next cut on BookMyStyle!`,
      });
    } catch {}
  };

  /* ---- review: star + tag handlers ---- */
  const pickStar = (n: number) => {
    // switching between happy and unhappy ratings changes the tag list, so reset tags
    if ((n >= 4) !== (myRating >= 4)) setSelectedTags([]);
    setMyRating(n);
  };

  const toggleTag = (tag: string) =>
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));

  const submitReview = async () => {
    if (myRating === 0 || submittingReview) return;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      Alert.alert('Log in to review', 'Please log in to rate this shop.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Log in', onPress: () => router.push('/login') },
      ]);
      return;
    }

    setSubmittingReview(true);
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name')
      .eq('id', user.id)
      .maybeSingle();

    const name =
      profile?.full_name ||
      (user.user_metadata as any)?.full_name ||
      user.email?.split('@')[0] ||
      'Customer';

    const newRev = {
      id: String(Date.now()),
      shop_id: shopId,
      user_name: name,
      user_id: user.id,
      rating: myRating,
      comment: selectedTags.length ? selectedTags.join(' • ') : '',
      created_at: new Date().toISOString(),
    };
    setReviewsList((prev) => [
      newRev,
      ...prev.filter((r) => r.user_name !== name && r.user_id !== user.id && r.customer_id !== user.id),
    ]);

    await reviewService.addReview(
      String(shopId),
      name,
      myRating,
      selectedTags.length ? selectedTags.join(' • ') : ''
    );
    setSubmittingReview(false);

    setReviewSent(true);
    setMyRating(0);
    setSelectedTags([]);
    loadReviews();
  };

  /* ---- derived: dates ---- */
  const dates = useMemo(
    () => buildDates(Array.isArray(shop?.active_days) ? shop.active_days : null),
    [shop?.active_days]
  );

  // pick the first open day once the shop is loaded
  useEffect(() => {
    if (selectedDateStr || dates.length === 0) return;
    const first = dates.find((d) => d.isOpen) ?? dates[0];
    setSelectedDateStr(first.dateStr);
  }, [dates, selectedDateStr]);

  const selectedDate = dates.find((d) => d.dateStr === selectedDateStr) ?? null;
  const currentBarber = barbers.find((b) => b.id === selectedBarberId) ?? null;

  /* ---- who am I (to tell my own reservation from other people's) ---- */
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMyId(data.user?.id ?? null)).catch(() => {});
  }, []);

  /* ---- booked + reserved slots for this barber + date (live) ---- */
  const fetchAvailability = useCallback(
    async (initial = false) => {
      if (!selectedDateStr || !selectedBarberId || !shopId) return;
      if (initial) {
        setLoadingSlots(true);
        setAvailabilityError(false);
      }

      const { data, error } = await supabase.rpc('get_booked_slots', {
        p_shop_id: String(shopId),
        p_barber_id: String(selectedBarberId),
        p_date: selectedDateStr,
      });

      if (error) {
        if (__DEV__) {
          console.log('Availability check failed:', error);
        }
        setAvailabilityError(true);
        setBookedMinutes(new Set());
      } else {
        setAvailabilityError(false);
        const set = new Set<number>();
        (data ?? []).forEach((row: any) => {
          const m = toMinutes(row.slot_time ?? row);
          if (m != null) set.add(m);
        });
        setBookedMinutes(set);
      }

      // slots other people are choosing right now (only real barbers have reservations)
      if (UUID_RE.test(String(selectedBarberId))) {
        const { data: res } = await supabase
          .from('slot_reservations')
          .select('time, reserved_by, expires_at')
          .eq('barber_id', selectedBarberId)
          .eq('date', selectedDateStr)
          .gt('expires_at', new Date().toISOString());
        const rset = new Set<number>();
        (res ?? []).forEach((r: any) => {
          if (r.reserved_by === myId) return;
          const m = toMinutes(r.time);
          if (m != null) rset.add(m);
        });
        setReservedMinutes(rset);
      } else {
        setReservedMinutes(new Set());
      }

      if (initial) setLoadingSlots(false);
    },
    [selectedDateStr, selectedBarberId, shopId, myId]
  );

  useEffect(() => {
    fetchAvailability(true);

    // live: any change to reservations / bookings for this barber refreshes the list
    const channel = supabase
      .channel(`slots-${selectedBarberId}-${selectedDateStr}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'slot_reservations' }, () =>
        fetchAvailability()
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () =>
        fetchAvailability()
      )
      .subscribe();

    // reservations expire on their own (no event), so also re-check every 10 seconds
    const timer = setInterval(() => fetchAvailability(), 10000);

    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [fetchAvailability, selectedBarberId, selectedDateStr]);

  /* ---- reserve the tapped slot (no extra button) ---- */
  const pickSlot = async (slot: Slot) => {
    if (slot.isPast || slot.isBooked || slot.isReserved) return;
    setSelectedMinutes(slot.minutes); // optimistic

    if (!selectedBarberId || !selectedDateStr || !UUID_RE.test(String(selectedBarberId))) return;

    const { data, error } = await supabase.rpc('reserve_slot', {
      p_barber: selectedBarberId,
      p_date: selectedDateStr,
      p_time: slot.time,
    });
    if (error) {
      if (__DEV__) {
        console.log('reserve_slot failed (run the slot-reservations SQL):', error.message);
      }
      return; // fall back to normal behaviour
    }
    if (data === 'reserved' || data === 'taken') {
      setSelectedMinutes(null);
      Alert.alert(
        data === 'taken' ? 'Just booked' : 'Being reserved',
        data === 'taken'
          ? 'Someone just booked this time. Please pick another.'
          : 'Someone else is booking this time right now. Pick another, or try again in a few minutes.'
      );
      fetchAvailability();
    }
  };

  // keep my reservation alive while I'm on this screen with a time selected
  useEffect(() => {
    if (selectedMinutes == null || !selectedBarberId || !selectedDateStr) return;
    if (!UUID_RE.test(String(selectedBarberId))) return;
    const time = formatMinutes(selectedMinutes);
    const timer = setInterval(async () => {
      const { data } = await supabase.rpc('reserve_slot', {
        p_barber: selectedBarberId,
        p_date: selectedDateStr,
        p_time: time,
      });
      if (data === 'reserved' || data === 'taken') {
        setSelectedMinutes(null);
        fetchAvailability();
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [selectedMinutes, selectedBarberId, selectedDateStr, fetchAvailability]);

  // let go of the slot when nothing is selected or when leaving the screen
  useEffect(() => {
    if (selectedMinutes == null) supabase.rpc('release_my_slot').then(() => {}, () => {});
  }, [selectedMinutes]);
  useEffect(() => {
    return () => {
      supabase.rpc('release_my_slot').then(() => {}, () => {});
    };
  }, []);

  /* ---- derived: slots from the shop's real opening hours ---- */
  const slots: Slot[] = useMemo(() => {
    if (!selectedDate || !selectedDate.isOpen) return [];

    const open = shop?.opens_at ? toMinutes(shop.opens_at) : null;
    const close = shop?.closes_at ? toMinutes(shop.closes_at) : null;
    const openMin = open ?? 9 * 60;
    let closeMin = close ?? 21 * 60;
    if (closeMin <= openMin) closeMin = 24 * 60;

    const duration = totalDurationMin;
    const isToday = selectedDate.dateStr === todayStr();
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();

    const lunchStr = currentBarber?.lunchBreak || '01:00 PM - 02:00 PM';
    const maxCapacity = currentBarber?.maxDailySlots ? Number(currentBarber.maxDailySlots) : 15;

    const list: Slot[] = [];
    for (let m = openMin; m + duration <= closeMin; m += SLOT_STEP_MIN) {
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
  }, [selectedDate, shop?.opens_at, shop?.closes_at, totalDurationMin, bookedMinutes, reservedMinutes, currentBarber]);

  // drop the chosen time if it stops being available (date / barber / service changed)
  useEffect(() => {
    if (selectedMinutes == null) return;
    const slot = slots.find((s) => s.minutes === selectedMinutes);
    if (!slot || slot.isPast || slot.isBooked || slot.isReserved) setSelectedMinutes(null);
  }, [slots, selectedMinutes]);

  const availableCount = slots.filter((s) => !s.isPast && !s.isBooked && !s.isReserved).length;
  const selectedSlot = slots.find((s) => s.minutes === selectedMinutes) ?? null;

  const openStatus = getOpenStatus(shop);

  /* ---- gallery ---- */
  const gallery: string[] = useMemo(() => {
    const imgs: string[] = [];
    if (Array.isArray(shop?.image_urls)) imgs.push(...shop.image_urls);
    if (shop?.cover_image_url && !imgs.includes(shop.cover_image_url)) imgs.unshift(shop.cover_image_url);
    if (shop?.image_url && !imgs.includes(shop.image_url)) imgs.unshift(shop.image_url);
    return imgs.filter(Boolean);
  }, [shop]);

  const galleryScrollRef = useRef<any>(null);
  const isForwardRef = useRef(true);

  useEffect(() => {
    if (gallery.length < 2) return;
    const timer = setInterval(() => {
      setGalleryIndex((prev) => {
        let next: number;
        if (isForwardRef.current) {
          next = prev + 1;
          if (next >= gallery.length - 1) {
            next = gallery.length - 1;
            isForwardRef.current = false;
          }
        } else {
          next = prev - 1;
          if (next <= 0) {
            next = 0;
            isForwardRef.current = true;
          }
        }
        galleryScrollRef.current?.scrollTo({ x: next * screenWidth, animated: true });
        return next;
      });
    }, 3500);
    return () => clearInterval(timer);
  }, [gallery.length]);

  const onGalleryScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setGalleryIndex(Math.round(e.nativeEvent.contentOffset.x / screenWidth));

  /* ---- ratings ---- */
  const averageRating =
    reviewsList.length > 0
      ? (
          reviewsList.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) /
          reviewsList.length
        ).toFixed(1)
      : null;

  /* ---- actions ---- */
  const canBook = !!(currentBarber && selectedServices.length > 0 && selectedDate && selectedSlot);

  const handleProceedToCheckout = () => {
    if (!canBook || !currentBarber || selectedServices.length === 0 || !selectedDate || !selectedSlot) return;

    const endMinutes = selectedSlot.minutes + totalDurationMin;
    const serviceNameStr = selectedServices.map((s) => s.name).join(', ');

    router.push({
      pathname: '/checkout',
      params: {
        shopId: String(shopId),
        shopName: String(shopName),
        shopImage: String(gallery[0] ?? ''),
        address: String(shop?.address ?? ''),
        barberId: String(currentBarber.id),
        barberName: String(currentBarber.name),
        barberAvatar: String(currentBarber.avatar ?? ''),
        serviceId: String(selectedServiceIds[0] ?? ''),
        serviceName: serviceNameStr,
        serviceDuration: `${totalDurationMin} mins`,
        selectedDate: String(selectedDate.dateStr),
        selectedDateLabel: String(selectedDate.fullDate),
        selectedTime: String(selectedSlot.time),
        selectedTimeRange: `${selectedSlot.time} to ${formatMinutes(endMinutes)}`,
        totalPrice: String(subtotal),
        services: JSON.stringify(selectedServices.map((s) => ({ ...s, duration: `${s.duration} mins` }))),
        paymentMethod: 'Pay at Shop',
      },
    });
  };

  const openDirections = () => {
    const dest =
      shop?.latitude != null && shop?.longitude != null
        ? `${shop.latitude},${shop.longitude}`
        : encodeURIComponent(`${shopName} ${shop?.address ?? ''}`);
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest}`).catch(() => {});
  };

  const callShop = () => {
    if (!shop?.phone) return;
    Linking.openURL(`tel:${String(shop.phone).replace(/[^\d+]/g, '')}`).catch(() => {});
  };

  /* ---- small renderers ---- */
  const SectionTitle = ({ title, right }: { title: string; right?: string }) => (
    <View className="flex-row items-center justify-between mb-3">
      <Text className="font-extrabold text-[18px]" style={{ color: colors.text }}>
        {title}
      </Text>
      {right ? (
        <Text className="text-[12px] font-semibold" style={{ color: colors.muted }}>
          {right}
        </Text>
      ) : null}
    </View>
  );

  const slotWidth = (screenWidth - 32 - 20) / 3;

  /* ---------------------------------------------------------------- */
  /* Loading / error                                                   */
  /* ---------------------------------------------------------------- */

  if (isLoading && !shop) {
    return (
      <View className="flex-1" style={{ backgroundColor: colors.background }}>
        <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
        <SafeAreaView edges={['top']} className="flex-row items-center px-4 pt-3">
          <Pressable
            onPress={() => router.back()}
            className="h-12 w-12 rounded-full items-center justify-center mr-3"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="chevron-left" size={24} color={colors.text} />
          </Pressable>
          <Text className="font-extrabold text-[18px]" style={{ color: colors.text }}>
            {paramShopName}
          </Text>
        </SafeAreaView>
        <View className="pt-12 items-center justify-center">
          <ActivityIndicator color={colors.accent} size="small" />
          <Text className="text-[12px] mt-2" style={{ color: colors.muted }}>
            Loading shop details...
          </Text>
        </View>
      </View>
    );
  }

  if (loadError || !shop) {
    return (
      <SafeAreaView className="flex-1" style={{ backgroundColor: colors.background }}>
        <View className="px-4 py-2">
          <Pressable
            onPress={() => router.back()}
            className="h-12 w-12 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="chevron-left" size={24} color={colors.text} />
          </Pressable>
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <Feather name="wifi-off" size={30} color={colors.accent} />
          <Text className="font-extrabold text-[17px] mt-4" style={{ color: colors.text }}>
            {loadError ? 'Could not load this shop' : 'Shop not found'}
          </Text>
          <Text className="text-[13px] text-center mt-1" style={{ color: colors.muted }}>
            {loadError ?? 'It may have been removed. Go back and pick another shop.'}
          </Text>
          <Pressable
            onPress={loadShop}
            className="rounded-full px-6 py-3 mt-5"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-extrabold text-[13px]">Try again</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      <ScrollView
        ref={scrollViewRef}
        className="flex-1"
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ paddingBottom: 230, backgroundColor: colors.background }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.card}
          />
        }
      >
        {/* HERO GALLERY */}
        <View className="relative w-full" style={{ height: 240, backgroundColor: '#18181B' }}>
          {gallery.length > 0 ? (
            <ScrollView
              ref={galleryScrollRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={onGalleryScroll}
            >
              {gallery.map((uri, i) => (
                <Image
                  key={`${uri}-${i}`}
                  source={{ uri }}
                  style={{ width: screenWidth, height: 240 }}
                  resizeMode="cover"
                />
              ))}
            </ScrollView>
          ) : (
            <View className="w-full h-full items-center justify-center">
              <MaterialCommunityIcons name="storefront-outline" size={52} color="#52525B" />
            </View>
          )}

          <SafeAreaView
            edges={['top']}
            className="absolute top-0 left-0 right-0 flex-row justify-between px-4 pt-2 z-10"
            pointerEvents="box-none"
          >
            <Pressable
              onPress={() => router.back()}
              className="h-12 w-12 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <Feather name="chevron-left" size={24} color={colors.text} />
            </Pressable>

            <Pressable
              onPress={shareShop}
              className="h-12 w-12 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <Feather name="share-2" size={19} color={colors.text} />
            </Pressable>
          </SafeAreaView>

          {gallery.length > 1 ? (
            <View className="absolute bottom-10 left-0 right-0 flex-row items-center justify-center gap-1.5">
              {gallery.map((_, i) => (
                <View
                  key={i}
                  className="h-1.5 rounded-full"
                  style={{
                    width: i === galleryIndex ? 20 : 6,
                    backgroundColor: i === galleryIndex ? '#FFFFFF' : 'rgba(255,255,255,0.5)',
                  }}
                />
              ))}
            </View>
          ) : null}
        </View>

        {/* CONTENT SHEET */}
        <View
          className="px-4 pt-6"
          style={{
            marginTop: -28,
            borderTopLeftRadius: 32,
            borderTopRightRadius: 32,
            backgroundColor: colors.background,
          }}
        >
          {/* TITLE + HEART */}
          <View className="flex-row items-center justify-between mb-2">
            <View className="flex-1 mr-3">
              <Text
                className="font-extrabold text-[26px] leading-[31px]"
                style={{ color: colors.text }}
                numberOfLines={2}
              >
                {shopName}
              </Text>
            </View>

            <Pressable
              onPress={toggleFavorite}
              className="h-12 w-12 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <Ionicons
                name={isLiked ? 'heart' : 'heart-outline'}
                size={22}
                color={isLiked ? '#EF4444' : colors.muted}
              />
            </Pressable>
          </View>

          {/* RATING + STATUS */}
          <View className="flex-row flex-wrap items-center mb-5 gap-y-2">
            <View className="flex-row items-center mr-3">
              <Ionicons name="star" size={16} color={averageRating ? '#F59E0B' : colors.muted} />
              <Text className="font-extrabold text-[14px] ml-1.5" style={{ color: colors.text }}>
                {averageRating ?? 'New'}
              </Text>
              {averageRating ? (
                <Text className="text-[13px] ml-1" style={{ color: colors.muted }}>
                  ({reviewsList.length})
                </Text>
              ) : null}
            </View>

            {openStatus ? (
              <View
                className="flex-row items-center rounded-full px-3 py-1.5 mr-2"
                style={{
                  backgroundColor: openStatus.open
                    ? isDarkMode
                      ? '#052E22'
                      : '#ECFDF5'
                    : colors.soft,
                }}
              >
                <View
                  className="h-2 w-2 rounded-full mr-1.5"
                  style={{ backgroundColor: openStatus.open ? '#10B981' : colors.muted }}
                />
                <Text
                  className="font-semibold text-[12px]"
                  style={{
                    color: openStatus.open ? (isDarkMode ? '#6EE7B7' : '#047857') : colors.muted,
                  }}
                >
                  {openStatus.label}
                </Text>
              </View>
            ) : null}
          </View>

          {/* TABS */}
          <View className="flex-row rounded-full p-1.5 mb-6" style={{ backgroundColor: colors.track }}>
            {TABS.map((tab) => {
              const on = activeTab === tab;
              return (
                <Pressable
                  key={tab}
                  onPress={() => setActiveTab(tab)}
                  className="flex-1 items-center justify-center rounded-full py-3"
                  style={on ? { backgroundColor: colors.card, ...cardShadow } : undefined}
                >
                  <Text
                    className="font-bold text-[13px]"
                    style={{ color: on ? colors.text : colors.muted }}
                  >
                    {tab}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* ============ BOOKING TAB ============ */}
          {activeTab === 'Booking' ? (
            <View>
              {/* BARBER */}
              <View className="mb-7">
                <SectionTitle title="Select Barber" />
                {barbers.length === 0 ? (
                  <Text className="text-[13px]" style={{ color: colors.muted }}>
                    No barbers are available at this shop yet.
                  </Text>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {barbers.map((barber) => {
                      const on = selectedBarberId === barber.id;
                      return (
                        <Pressable
                          key={barber.id}
                          onPress={() => setSelectedBarberId(barber.id)}
                          className="flex-row items-center rounded-2xl p-2.5 pr-4"
                          style={{
                            backgroundColor: on ? colors.accent : colors.card,
                            ...cardShadow,
                          }}
                        >
                          {barber.avatar ? (
                            <Image
                              source={{ uri: barber.avatar }}
                              className="h-11 w-11 rounded-full mr-3"
                              style={{ backgroundColor: colors.soft }}
                            />
                          ) : (
                            <View
                              className="h-11 w-11 rounded-full items-center justify-center mr-3"
                              style={{ backgroundColor: on ? 'rgba(255,255,255,0.2)' : colors.soft }}
                            >
                              <Feather name="user" size={18} color={on ? '#FFFFFF' : colors.muted} />
                            </View>
                          )}
                          <View>
                            <Text
                              className="font-extrabold text-[14px]"
                              style={{ color: on ? '#FFFFFF' : colors.text }}
                            >
                              {barber.name}
                            </Text>
                            <Text
                              className="text-[12px] mt-0.5"
                              style={{ color: on ? '#FFE4EA' : colors.muted }}
                            >
                              {barber.role}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>

              {/* SERVICE */}
              <View className="mb-7">
                <SectionTitle title="Services (Select one or more)" />
                {services.length === 0 ? (
                  <Text className="text-[13px]" style={{ color: colors.muted }}>
                    This shop has not added any services yet.
                  </Text>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {services.map((service) => {
                      const on = selectedServiceIds.includes(service.id);
                      return (
                        <Pressable
                          key={service.id}
                          onPress={() => toggleServiceSelection(service)}
                          className="rounded-2xl px-4 py-3.5"
                          style={{
                            backgroundColor: on ? colors.dark : colors.card,
                            ...cardShadow,
                          }}
                        >
                          <Text
                            className="font-extrabold text-[14px]"
                            style={{ color: on ? colors.onDark : colors.text }}
                          >
                            {service.name}
                          </Text>
                          <Text
                            className="text-[12px] mt-1 font-medium"
                            style={{ color: on ? colors.onDark : colors.muted, opacity: on ? 0.75 : 1 }}
                          >
                            {service.duration} mins • {CURRENCY}
                            {service.price}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>

              {/* DATE */}
              <View className="mb-7">
                <SectionTitle title={selectedDate?.monthLabel ?? 'Select Date'} />
                <View className="flex-row justify-between" style={{ gap: 6 }}>
                  {dates.map((item) => {
                    const on = selectedDateStr === item.dateStr;
                    return (
                      <Pressable
                        key={item.dateStr}
                        disabled={!item.isOpen}
                        onPress={() => setSelectedDateStr(item.dateStr)}
                        className="flex-1 items-center justify-between py-2.5 rounded-full"
                        style={{
                          height: 80,
                          backgroundColor: on ? colors.accent : colors.card,
                          opacity: item.isOpen ? 1 : 0.4,
                          ...(on ? {} : cardShadow),
                        }}
                      >
                        <Text
                          className="text-[11px] font-semibold"
                          style={{ color: on ? '#FFE4EA' : colors.muted }}
                        >
                          {item.dayName}
                        </Text>
                        <View
                          className="h-10 w-10 rounded-full items-center justify-center"
                          style={{ backgroundColor: on ? '#FFFFFF' : 'transparent' }}
                        >
                          <Text
                            className="font-extrabold text-[18px]"
                            style={{ color: on ? colors.accent : colors.text }}
                          >
                            {item.dayNumber}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* TIME */}
              <View className="mb-6">
                <SectionTitle
                  title="Select Time Slot"
                  right={
                    selectedDate?.isOpen && slots.length > 0
                      ? `${availableCount} available`
                      : undefined
                  }
                />

                {availabilityError ? (
                  <View
                    className="flex-row items-center rounded-2xl px-4 py-3 mb-3"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Feather name="alert-circle" size={15} color={colors.accent} />
                    <Text className="flex-1 ml-2.5 text-[12px] font-semibold" style={{ color: colors.accent }}>
                      Could not check live availability. Some times may already be taken.
                    </Text>
                  </View>
                ) : null}

                {!selectedDate?.isOpen ? (
                  <View className="rounded-2xl items-center py-8" style={{ backgroundColor: colors.card, ...cardShadow }}>
                    <Feather name="moon" size={24} color={colors.muted} />
                    <Text className="text-[13px] mt-2" style={{ color: colors.muted }}>
                      The shop is closed on this day.
                    </Text>
                  </View>
                ) : loadingSlots ? (
                  <View className="py-8 items-center">
                    <ActivityIndicator color={colors.accent} />
                  </View>
                ) : slots.length === 0 ? (
                  <View className="rounded-2xl items-center py-8" style={{ backgroundColor: colors.card, ...cardShadow }}>
                    <Text className="text-[13px]" style={{ color: colors.muted }}>
                      No time slots fit this service before closing time.
                    </Text>
                  </View>
                ) : (
                  <View className="flex-row flex-wrap" style={{ gap: 10 }}>
                    {slots.map((slot) => {
                      const unavailable = slot.isPast || slot.isBooked || slot.isReserved;
                      const reserving = slot.isReserved && !slot.isBooked && !slot.isPast;
                      const on = selectedMinutes === slot.minutes;
                      return (
                        <Pressable
                          key={slot.minutes}
                          disabled={unavailable}
                          onPress={() => pickSlot(slot)}
                          className="items-center justify-center rounded-2xl py-3"
                          style={{
                            width: slotWidth,
                            backgroundColor: on
                              ? colors.accent
                              : reserving
                                ? 'transparent'
                                : unavailable
                                  ? colors.soft
                                  : colors.card,
                            opacity: unavailable && !reserving ? 0.55 : 1,
                            borderWidth: 1,
                            borderColor: on ? colors.accent : reserving ? '#F59E0B' : colors.border,
                            overflow: 'hidden',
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
                          ) : null}
                          {slot.isBooked && !slot.isPast ? (
                            <Text className="text-[9px] font-bold mt-0.5" style={{ color: colors.accent }}>
                              Booked
                            </Text>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          ) : activeTab === 'About' ? (
            /* ============ ABOUT TAB ============ */
            <View className="mb-6">
              {/* shop */}
              <View className="rounded-[24px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
                <Text className="font-extrabold text-[16px] mb-2" style={{ color: colors.text }}>
                  About {shopName}
                </Text>
                <Text className="text-[14px] leading-[22px]" style={{ color: colors.muted }}>
                  {shop.description?.trim() ||
                    `${shopName} is a barbershop on BookMyStyle. Book a slot with your favourite barber in a few taps.`}
                </Text>
              </View>

              {/* barber */}
              {currentBarber ? (
                <View className="rounded-[24px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
                  <View className="flex-row items-center mb-3">
                    {currentBarber.avatar ? (
                      <Image
                        source={{ uri: currentBarber.avatar }}
                        className="h-12 w-12 rounded-full mr-3"
                        style={{ backgroundColor: colors.soft }}
                      />
                    ) : (
                      <View
                        className="h-12 w-12 rounded-full items-center justify-center mr-3"
                        style={{ backgroundColor: colors.soft }}
                      >
                        <Feather name="user" size={20} color={colors.muted} />
                      </View>
                    )}
                    <View className="flex-1">
                      <Text className="font-extrabold text-[15px]" style={{ color: colors.text }}>
                        {currentBarber.name}
                      </Text>
                      <Text className="text-[12px]" style={{ color: colors.muted }}>
                        {[currentBarber.role, experienceLabel(currentBarber.experience)]
                          .filter(Boolean)
                          .join(' • ')}
                      </Text>
                    </View>
                  </View>

                  {currentBarber.specialties.length > 0 ? (
                    <View className="flex-row flex-wrap gap-2">
                      {currentBarber.specialties.map((s) => (
                        <View key={s} className="rounded-full px-3 py-1.5" style={{ backgroundColor: colors.pink }}>
                          <Text className="text-[11px] font-bold" style={{ color: colors.accent }}>
                            {s}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* location + hours */}
              <View className="rounded-[24px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
                <Text className="font-extrabold text-[16px] mb-3" style={{ color: colors.text }}>
                  Location & Hours
                </Text>

                <View className="flex-row items-start mb-3">
                  <Feather name="map-pin" size={16} color={colors.accent} style={{ marginTop: 2 }} />
                  <Text className="flex-1 text-[14px] ml-3 leading-[20px]" style={{ color: colors.muted }}>
                    {shop.address || 'Address not provided'}
                  </Text>
                </View>

                <View className="flex-row items-center mb-4">
                  <Feather name="clock" size={16} color={colors.accent} />
                  <Text className="flex-1 text-[14px] ml-3" style={{ color: colors.muted }}>
                    {shop.opens_at && shop.closes_at
                      ? `${openStatus?.open ? 'Open now' : 'Hours'} • ${formatMinutes(
                          toMinutes(shop.opens_at) ?? 0
                        )} - ${formatMinutes(toMinutes(shop.closes_at) ?? 0)}`
                      : 'Hours not provided'}
                  </Text>
                </View>

                {Array.isArray(shop.active_days) && shop.active_days.length > 0 ? (
                  <View className="flex-row justify-between mb-4">
                    {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => {
                      const on = shop.active_days.includes(i);
                      return (
                        <View
                          key={i}
                          className="h-9 w-9 rounded-full items-center justify-center"
                          style={{ backgroundColor: on ? colors.dark : colors.soft }}
                        >
                          <Text
                            className="font-extrabold text-[12px]"
                            style={{ color: on ? colors.onDark : colors.muted }}
                          >
                            {d}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                <View className="flex-row gap-2.5">
                  <Pressable
                    onPress={openDirections}
                    className="flex-1 flex-row items-center justify-center rounded-full py-3.5"
                    style={{ backgroundColor: colors.soft }}
                  >
                    <Feather name="navigation" size={15} color={colors.text} />
                    <Text className="ml-2 font-extrabold text-[13px]" style={{ color: colors.text }}>
                      Directions
                    </Text>
                  </Pressable>
                  {shop.phone ? (
                    <Pressable
                      onPress={callShop}
                      className="flex-1 flex-row items-center justify-center rounded-full py-3.5"
                      style={{ backgroundColor: colors.soft }}
                    >
                      <Feather name="phone" size={15} color={colors.text} />
                      <Text className="ml-2 font-extrabold text-[13px]" style={{ color: colors.text }}>
                        Call
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {/* amenities */}
              {Array.isArray(shop.amenities) && shop.amenities.length > 0 ? (
                <View className="rounded-[24px] p-5" style={{ backgroundColor: colors.card, ...cardShadow }}>
                  <Text className="font-extrabold text-[16px] mb-3" style={{ color: colors.text }}>
                    Amenities
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {shop.amenities.map((a: string) => (
                      <View
                        key={a}
                        className="flex-row items-center rounded-full px-3.5 py-2"
                        style={{ backgroundColor: colors.soft }}
                      >
                        <Feather name="check" size={12} color={colors.accent} />
                        <Text className="ml-1.5 text-[12px] font-semibold" style={{ color: colors.text }}>
                          {a}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          ) : (
            /* ============ REVIEWS TAB ============ */
            <View className="mb-6">
              {/* RATE THIS SHOP (stars + tags, no typing) */}
              <View className="rounded-[24px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
                {reviewSent || hasAlreadyReviewed ? (
                  <View className="items-center py-2">
                    <Feather name="check-circle" size={26} color={colors.accent} />
                    <Text className="font-extrabold text-[15px] mt-2 text-center" style={{ color: colors.text }}>
                      {hasAlreadyReviewed ? 'You have already reviewed this shop' : 'Thanks for your review!'}
                    </Text>
                  </View>
                ) : (
                  <>
                    <Text className="font-extrabold text-[16px] mb-1" style={{ color: colors.text }}>
                      Rate your experience
                    </Text>
                    <Text className="text-[12px] mb-4" style={{ color: colors.muted }}>
                      Tap a star, pick what fits, and post.
                    </Text>

                    {/* stars */}
                    <View className="flex-row items-center justify-center mb-2" style={{ gap: 8 }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Pressable key={n} onPress={() => pickStar(n)} hitSlop={6}>
                          <Ionicons
                            name={n <= myRating ? 'star' : 'star-outline'}
                            size={36}
                            color={n <= myRating ? '#F59E0B' : colors.muted}
                          />
                        </Pressable>
                      ))}
                    </View>
                    <Text
                      className="text-center font-bold text-[13px] mb-4"
                      style={{ color: myRating ? colors.text : colors.muted }}
                    >
                      {myRating ? RATING_LABELS[myRating - 1] : 'Select a rating'}
                    </Text>

                    {/* tags */}
                    {myRating > 0 ? (
                      <View className="flex-row flex-wrap mb-4" style={{ gap: 8 }}>
                        {(myRating >= 4 ? TAGS_POSITIVE : TAGS_NEGATIVE).map((tag) => {
                          const on = selectedTags.includes(tag);
                          return (
                            <Pressable
                              key={tag}
                              onPress={() => toggleTag(tag)}
                              className="rounded-full px-3.5 py-2"
                              style={{ backgroundColor: on ? colors.accent : colors.soft }}
                            >
                              <Text
                                className="text-[12px] font-bold"
                                style={{ color: on ? '#FFFFFF' : colors.text }}
                              >
                                {tag}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}

                    <Pressable
                      onPress={submitReview}
                      disabled={myRating === 0 || submittingReview}
                      className="flex-row items-center justify-center rounded-full py-3.5 active:opacity-90"
                      style={{
                        backgroundColor: colors.accent,
                        opacity: myRating === 0 || submittingReview ? 0.45 : 1,
                      }}
                    >
                      {submittingReview ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <Text className="text-white font-extrabold text-[14px]">Place Review</Text>
                      )}
                    </Pressable>
                  </>
                )}
              </View>

              {reviewsList.length === 0 ? (
                <View
                  className="rounded-2xl items-center py-10"
                  style={{ backgroundColor: colors.card, ...cardShadow }}
                >
                  <Text className="text-[13px]" style={{ color: colors.muted }}>
                    No reviews yet for this shop.
                  </Text>
                </View>
              ) : (
                reviewsList.map((rev: any) => (
                  <View
                    key={rev.id}
                    className="rounded-[24px] p-5 mb-3"
                    style={{ backgroundColor: colors.card, ...cardShadow }}
                  >
                    <View className="flex-row justify-between items-center mb-1.5">
                      <Text className="font-extrabold text-[14px]" style={{ color: colors.text }}>
                        {rev.user_name || 'Customer'}
                      </Text>
                      <Text className="text-[12px]" style={{ color: colors.muted }}>
                        {rev.created_at ? new Date(rev.created_at).toLocaleDateString() : 'Recently'}
                      </Text>
                    </View>

                    <View className="flex-row items-center justify-between mb-2">
                      <View className="flex-row items-center">
                        {[...Array(Math.min(5, Math.max(1, Number(rev.rating) || 5)))].map((_, i) => (
                          <Ionicons key={i} name="star" size={13} color="#F59E0B" style={{ marginRight: 2 }} />
                        ))}
                      </View>
                      <Text className="text-[11px] font-bold" style={{ color: colors.muted }}>
                        {Number(rev.rating || 5).toFixed(1)} / 5.0
                      </Text>
                    </View>

                    {rev.comment ? (
                      <Text className="text-[13px] leading-[20px]" style={{ color: colors.muted }}>
                        {rev.comment}
                      </Text>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* BOTTOM ACTION */}
      <SafeAreaView
        edges={['bottom']}
        className="absolute bottom-0 left-0 right-0 px-4 pt-3 pb-2"
        style={{
          backgroundColor: colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}
      >
        {activeTab === 'Booking' ? (
          <>
            <View
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-3"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <View className="flex-row items-center flex-1 mr-3">
                <View
                  className="h-10 w-10 rounded-full items-center justify-center"
                  style={{ backgroundColor: colors.pink }}
                >
                  <Feather name="calendar" size={17} color={colors.accent} />
                </View>
                <View className="ml-3 flex-1">
                  <Text
                    className="font-extrabold text-[13px]"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                  >
                    {selectedDate?.fullDate ?? 'Pick a date'}
                  </Text>
                  <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                    {selectedSlot ? selectedSlot.time : 'Pick a time'}
                    {currentBarber ? ` • ${currentBarber.name}` : ''}
                  </Text>
                </View>
              </View>

              {selectedServices.length > 0 ? (
                <Text className="font-extrabold text-[17px]" style={{ color: colors.accent }}>
                  {CURRENCY}
                  {subtotal}
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={handleProceedToCheckout}
              disabled={!canBook}
              className="flex-row items-center justify-center rounded-full py-[18px] active:opacity-90"
              style={{ backgroundColor: colors.accent, opacity: canBook ? 1 : 0.45 }}
            >
              <Text className="text-white font-extrabold text-[16px] mr-2">
                {canBook ? 'Book Appointment' : 'Select a time to continue'}
              </Text>
              {canBook ? <Feather name="arrow-right" size={19} color="#FFFFFF" /> : null}
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={() => setActiveTab('Booking')}
            className="flex-row items-center justify-center rounded-full py-[18px] active:opacity-90"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-extrabold text-[16px] mr-2">Select Date & Time Slot</Text>
            <Feather name="arrow-right" size={19} color="#FFFFFF" />
          </Pressable>
        )}
      </SafeAreaView>
    </View>
  );
}