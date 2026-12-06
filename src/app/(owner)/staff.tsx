import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';

/* ------------------------------------------------------------------ */
/* Config + types                                                      */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
const TABS = ['All Staff', 'Requests', 'Top Performers', 'Past Staff'] as const;
type Tab = (typeof TABS)[number];
type Colors = Record<string, string>;

const EXPERIENCE = [
  { id: '1-2', label: '1–2 Years' },
  { id: '3-5', label: '3–5 Years' },
  { id: '5+', label: '5+ Years' },
] as const;
type Experience = (typeof EXPERIENCE)[number]['id'];

type Staff = {
  id: string;
  userId: string | null;
  name: string;
  title: string;
  phone: string | null;
  email: string | null;
  experience: Experience | null;
  specialties: string[];
  avatar: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'removed' | 'left';
  createdAt: string | null;
  removedAt: string | null;
};

type Stats = { services: number; revenue: number; upcoming: number };

const fmtDate = (v: string | null) =>
  v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

// booking rows come from your bookings table; read the columns defensively
const bkName = (b: any) => b.customer_name ?? b.customerName ?? 'Client';
const bkServices = (b: any) =>
  Array.isArray(b.services)
    ? b.services.map((x: any) => x?.name).filter(Boolean).join(', ')
    : b.service_name ?? b.serviceName ?? 'Service';
const bkWhen = (b: any) => [b.date, b.time].filter(Boolean).join(' • ');

function AvatarImage({ uri, name = '', size = 56, bg }: { uri: string | null; name?: string; size?: number; bg: string }) {
  const clean = uri && uri.trim().length > 0 ? uri.trim() : null;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [clean]);

  if (clean && !failed) {
    return (
      <Image
        source={{ uri: clean }}
        onError={() => {
          if (__DEV__) {
            console.log('Barber image failed to load:', clean);
          }
          setFailed(true);
        }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg }}
        resizeMode="cover"
      />
    );
  }
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#BD003D', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: size * 0.36 }}>{initials}</Text>
    </View>
  );
}

const experienceLabel = (e: Experience | null) =>
  EXPERIENCE.find((x) => x.id === e)?.label ?? null;

const parsePrice = (v: any) => parseFloat(String(v ?? 0).replace(/[^\d.]/g, '')) || 0;

// Indian digit grouping: 1,23,456
const formatINR = (n: number) => {
  const rounded = Math.round(n * 100) / 100;
  const [intPart, dec] = Math.abs(rounded).toFixed(2).split('.');
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${CURRENCY}${grouped}${dec === '00' ? '' : `.${dec}`}`;
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function OwnerStaffScreen() {
  const { isDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#A8A2A5',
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
  const [shop, setShop] = useState<{ id: string; name: string } | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const [loggedIn, setLoggedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showBanner = (type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 3500);
  };
  useEffect(
    () => () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    },
    []
  );

  /* ---- ui ---- */
  const [tab, setTab] = useState<Tab>('All Staff');

  /* ---- barber history ---- */
  const [historyFor, setHistoryFor] = useState<Staff | null>(null);
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  /* ---- load this owner's shop, its barbers and their numbers ---- */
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

      const { data: shopRows, error: shopError } = await supabase
        .from('shops')
        .select('id,name')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: true })
        .limit(1);
      if (shopError) throw shopError;

      const myShop = shopRows?.[0] ? { id: String(shopRows[0].id), name: shopRows[0].name } : null;
      setShop(myShop);
      if (!myShop) {
        setStaff([]);
        setStats({});
        return;
      }

      const [barberRes, bookingRes] = await Promise.all([
        supabase
          .from('barbers')
          .select('*')
          .eq('shop_id', myShop.id)
          .order('created_at', { ascending: true }),
        supabase
          .from('bookings')
          .select('barber_id,status,total_price')
          .eq('shop_id', myShop.id)
          .limit(5000),
      ]);
      if (barberRes.error) throw barberRes.error;

      const mappedStaff = await Promise.all(
        (barberRes.data ?? []).map(async (b: any) => {
          let av = b.avatar_url || b.photo_url || b.avatar || b.image_url || null;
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
            userId: b.user_id ? String(b.user_id) : null,
            name: b.full_name || b.name || 'Barber',
            title: b.title || b.role || 'Barber',
            phone: b.phone ?? null,
            email: b.email ?? null,
            experience: b.experience ?? null,
            specialties: Array.isArray(b.specialties) ? b.specialties : [],
            avatar: av,
            status: (b.status || 'pending') as Staff['status'],
            createdAt: b.created_at ?? null,
            removedAt: b.removed_at ?? null,
          };
        })
      );
      setStaff(mappedStaff);

      const map: Record<string, Stats> = {};
      (bookingRes.data ?? []).forEach((bk: any) => {
        const key = String(bk.barber_id ?? '');
        if (!key) return;
        map[key] = map[key] ?? { services: 0, revenue: 0, upcoming: 0 };
        if (bk.status === 'completed') {
          map[key].services += 1;
          map[key].revenue += parsePrice(bk.total_price);
        } else if (bk.status === 'upcoming') {
          map[key].upcoming += 1;
        }
      });
      setStats(map);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Staff load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load your team.');
    }
  }, []);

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

  /* ---- derived ---- */
  const roster = useMemo(() => staff.filter((s) => s.status === 'approved'), [staff]);
  const requests = useMemo(() => staff.filter((s) => s.status === 'pending'), [staff]);
  const past = useMemo(
    () => staff.filter((s) => s.status === 'removed' || s.status === 'left'),
    [staff]
  );
  const statOf = (id: string): Stats => stats[id] ?? { services: 0, revenue: 0, upcoming: 0 };

  const maxServices = Math.max(...roster.map((s) => statOf(s.id).services), 0);
  const maxRevenue = Math.max(...roster.map((s) => statOf(s.id).revenue), 0);
  const bestPerformerId =
    maxServices > 0 ? roster.find((s) => statOf(s.id).services === maxServices)?.id : undefined;
  const topEarnerId =
    maxRevenue > 0 ? roster.find((s) => statOf(s.id).revenue === maxRevenue)?.id : undefined;

  const ranked = useMemo(
    () =>
      [...roster].sort(
        (a, b) => statOf(b.id).revenue - statOf(a.id).revenue || statOf(b.id).services - statOf(a.id).services
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roster, stats]
  );

  /* ---- approve / decline ---- */
  const decide = async (member: Staff, status: 'approved' | 'rejected') => {
    setBusyId(member.id);
    let { error } = await supabase.rpc('approve_barber', {
      p_barber_id: member.id,
      p_status: status,
    });

    if (error) {
      const res = await supabase
        .from('barbers')
        .update({ status })
        .eq('id', member.id)
        .select('id');
      error = res.error;
    }
    setBusyId(null);

    if (error) {
      const msg = error?.message ?? '';
      if (/recursion/i.test(msg) || /function.*approve_barber/i.test(msg)) {
        Alert.alert(
          'Supabase Setup Required',
          'To enable barber approval without RLS restrictions, run this once in your Supabase SQL Editor:\n\ncreate or replace function public.approve_barber(p_barber_id uuid, p_status text)\nreturns boolean\nsecurity definer\nas $$\nbegin\n  update barbers set status = p_status where id = p_barber_id;\n  return true;\nend;\n$$ language plpgsql;'
        );
      } else {
        showBanner('error', msg || 'Could not update this request.');
      }
      return;
    }
    setStaff((prev) => prev.map((s) => (s.id === member.id ? { ...s, status } : s)));
    showBanner(
      'success',
      status === 'approved'
        ? `${member.name} joined your roster.`
        : `Declined ${member.name}'s request.`
    );
  };

  /* ---- remove from the team (kept in the database so history stays intact) ---- */
  const confirmRemove = (member: Staff) => {
    const upcoming = statOf(member.id).upcoming;
    const lines = [
      member.userId
        ? 'They lose access to your shop and can send a new request later.'
        : 'This barber will be taken off your team.',
      'Past bookings and revenue history are kept.',
    ];
    if (upcoming > 0) {
      lines.unshift(
        `${member.name} has ${upcoming} upcoming appointment${upcoming === 1 ? '' : 's'}. Finish or reassign them first.`
      );
    }

    Alert.alert(`Remove ${member.name} from your team?`, lines.join('\n\n'), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: upcoming > 0 ? 'Remove anyway' : 'Remove',
        style: 'destructive',
        onPress: async () => {
          setBusyId(member.id);
          let { error } = await supabase.rpc('approve_barber', {
            p_barber_id: member.id,
            p_status: 'removed',
          });
          if (error) {
            const res = await supabase
              .from('barbers')
              .update({ status: 'removed', removed_at: new Date().toISOString() })
              .eq('id', member.id)
              .select('id');
            error = res.error;
          }
          setBusyId(null);

          if (error) {
            showBanner('error', error?.message ?? 'Could not remove this barber.');
            return;
          }
          setStaff((prev) =>
            prev.map((s) =>
              s.id === member.id ? { ...s, status: 'removed', removedAt: new Date().toISOString() } : s
            )
          );
          showBanner('success', `${member.name} removed from your team.`);
        },
      },
    ]);
  };

  const openHistory = async (member: Staff) => {
    if (!shop) return;
    setHistoryFor(member);
    setHistoryRows([]);
    setHistoryError(null);
    setHistoryLoading(true);
    const { data, error } = await supabase
      .from('bookings')
      .select('*')
      .eq('shop_id', shop.id)
      .eq('barber_id', member.id)
      .limit(300);
    setHistoryLoading(false);
    if (error) {
      setHistoryError(error.message);
      return;
    }
    const rows = [...(data ?? [])];
    rows.sort((a: any, b: any) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
    setHistoryRows(rows);
  };

  const reinstate = async (member: Staff) => {
    setBusyId(member.id);
    let { error } = await supabase.rpc('approve_barber', {
      p_barber_id: member.id,
      p_status: 'approved',
    });
    if (error) {
      const res = await supabase
        .from('barbers')
        .update({ status: 'approved', removed_at: null })
        .eq('id', member.id)
        .select('id');
      error = res.error;
    }
    setBusyId(null);
    if (error) {
      showBanner('error', error?.message ?? 'Could not reinstate this barber.');
      return;
    }
    setStaff((prev) =>
      prev.map((s) => (s.id === member.id ? { ...s, status: 'approved', removedAt: null } : s))
    );
    showBanner('success', `${member.name} is back on your team.`);
  };

  const callMember = (phone: string) =>
    Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {});

  /* ---- shared renderers ---- */
  const StatsRow = ({ member }: { member: Staff }) => {
    const s = statOf(member.id);
    return (
      <View className="flex-row items-center rounded-2xl px-3 py-3.5" style={{ backgroundColor: colors.soft }}>
        <View className="flex-1 items-center">
          <Text className="text-[10px] font-bold tracking-wider" style={{ color: colors.muted }}>
            SERVICES DONE
          </Text>
          <Text className="font-extrabold text-[14px] mt-0.5" style={{ color: colors.text }}>
            {s.services}
          </Text>
        </View>
        <View style={{ width: 1, height: 28, backgroundColor: colors.border }} />
        <View className="flex-1 items-center">
          <Text className="text-[10px] font-bold tracking-wider" style={{ color: colors.muted }}>
            REVENUE
          </Text>
          <Text className="font-extrabold text-[14px] mt-0.5" style={{ color: colors.accent }}>
            {formatINR(s.revenue)}
          </Text>
        </View>
        <View style={{ width: 1, height: 28, backgroundColor: colors.border }} />
        <View className="flex-1 items-center">
          <Text className="text-[10px] font-bold tracking-wider" style={{ color: colors.muted }}>
            UPCOMING
          </Text>
          <Text className="font-extrabold text-[14px] mt-0.5" style={{ color: colors.text }}>
            {s.upcoming}
          </Text>
        </View>
      </View>
    );
  };

  /* ---------------------------------------------------------------- */
  /* No shop / not logged in                                           */
  /* ---------------------------------------------------------------- */

  if (!isLoading && (!loggedIn || (!loadError && !shop))) {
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
            {loggedIn ? 'No shop registered yet' : 'Log in to manage your team'}
          </Text>
          <Text className="text-[14px] text-center leading-[21px]" style={{ color: colors.muted }}>
            {loggedIn
              ? 'Register your barbershop to build your roster.'
              : 'Sign in with your shop owner account.'}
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
              Barbers & Staff
            </Text>
          </View>
        </View>

        {/* TABS */}
        <View className="rounded-full p-1.5" style={{ backgroundColor: colors.track }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1 }}
          >
            {TABS.map((t) => {
              const on = tab === t;
              const count =
                t === 'All Staff'
                  ? roster.length
                  : t === 'Requests'
                  ? requests.length
                  : t === 'Past Staff'
                  ? past.length
                  : null;
              return (
                <Pressable
                  key={t}
                  onPress={() => setTab(t)}
                  className="flex-row items-center justify-center rounded-full py-2.5 px-4"
                  style={[{ flexGrow: 1 }, on ? { backgroundColor: colors.card, ...cardShadow } : undefined]}
                >
                  <Text
                    className="font-bold text-[12px]"
                    style={{ color: on ? colors.text : colors.muted }}
                    numberOfLines={1}
                  >
                    {t}
                  </Text>
                  {count != null && count > 0 ? (
                    <View
                      className="ml-1.5 min-w-[18px] h-[18px] rounded-full items-center justify-center px-1"
                      style={{
                        backgroundColor:
                          t === 'Requests' ? colors.accent : on ? colors.dark : colors.border,
                      }}
                    >
                      <Text
                        className="font-extrabold text-[10px]"
                        style={{
                          color: t === 'Requests' ? '#FFFFFF' : on ? colors.onDark : colors.muted,
                        }}
                      >
                        {count}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {banner ? (
          <View
            className="flex-row items-center rounded-2xl px-4 py-3 mt-3"
            style={{ backgroundColor: banner.type === 'success' ? '#ECFDF5' : colors.pink }}
          >
            <Feather
              name={banner.type === 'success' ? 'check-circle' : 'alert-circle'}
              size={16}
              color={banner.type === 'success' ? '#047857' : colors.accent}
            />
            <Text
              className="flex-1 ml-2.5 font-semibold text-[13px]"
              style={{ color: banner.type === 'success' ? '#047857' : colors.accent }}
            >
              {banner.text}
            </Text>
          </View>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 60 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        {isLoading ? (
          <View className="py-20 items-center">
            <ActivityIndicator color={colors.accent} />
            <Text className="text-[13px] mt-3" style={{ color: colors.muted }}>
              Loading your team...
            </Text>
          </View>
        ) : loadError ? (
          <View className="rounded-2xl p-5 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <Feather name="wifi-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load your team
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
        ) : tab === 'Past Staff' ? (
          /* ============ PAST STAFF (history is kept) ============ */
          past.length === 0 ? (
            <View className="items-center rounded-[28px] px-8 py-14" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View
                className="h-16 w-16 rounded-full items-center justify-center mb-4"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="archive" size={26} color={colors.accent} />
              </View>
              <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
                No past staff
              </Text>
              <Text className="text-[13px] text-center leading-[19px]" style={{ color: colors.muted }}>
                Barbers you remove, or who leave on their own, appear here with their full history of services and revenue.
              </Text>
            </View>
          ) : (
            past.map((m) => (
              <View
                key={m.id}
                className="rounded-[28px] p-5 mb-4"
                style={{ backgroundColor: colors.card, ...cardShadow }}
              >
                <View className="flex-row items-center mb-3.5">
                  <AvatarImage bg={colors.soft} name={m.name} uri={m.avatar} size={52} />
                  <View className="flex-1 ml-4">
                    <Text className="font-extrabold text-[16px]" style={{ color: colors.text }} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                      {m.title}
                      {m.createdAt ? ` • Joined ${fmtDate(m.createdAt)}` : ''}
                      {m.removedAt ? ` • Left ${fmtDate(m.removedAt)}` : ''}
                    </Text>
                  </View>
                  <View className="rounded-full px-3 py-1.5" style={{ backgroundColor: colors.soft }}>
                    <Text className="font-extrabold text-[9px] tracking-wider" style={{ color: colors.muted }}>
                      {m.status === 'left' ? 'LEFT SHOP' : 'REMOVED'}
                    </Text>
                  </View>
                </View>

                <StatsRow member={m} />

                <View className="flex-row gap-2.5 mt-3.5">
                  <Pressable
                    onPress={() => openHistory(m)}
                    className="flex-1 flex-row items-center justify-center rounded-full py-3.5"
                    style={{ backgroundColor: colors.soft }}
                  >
                    <Feather name="clock" size={14} color={colors.text} />
                    <Text className="font-extrabold text-[13px] ml-1.5" style={{ color: colors.text }}>
                      View history
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => reinstate(m)}
                    disabled={busyId === m.id}
                    className="flex-1 flex-row items-center justify-center rounded-full py-3.5"
                    style={{ backgroundColor: colors.accent, opacity: busyId === m.id ? 0.6 : 1 }}
                  >
                    {busyId === m.id ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <>
                        <Feather name="rotate-ccw" size={14} color="#FFFFFF" />
                        <Text className="ml-1.5 text-white font-extrabold text-[13px]">Reinstate</Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </View>
            ))
          )
        ) : tab === 'Requests' ? (
          /* ============ JOIN REQUESTS ============ */
          requests.length === 0 ? (
            <View className="items-center rounded-[28px] px-8 py-14" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View
                className="h-16 w-16 rounded-full items-center justify-center mb-4"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="inbox" size={26} color={colors.accent} />
              </View>
              <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
                No pending requests
              </Text>
              <Text className="text-[13px] text-center leading-[19px]" style={{ color: colors.muted }}>
                When a barber picks {shop?.name ?? 'your shop'} while signing up, their request shows up here.
              </Text>
            </View>
          ) : (
            requests.map((m) => (
              <View
                key={m.id}
                className="rounded-[28px] p-5 mb-4"
                style={{ backgroundColor: colors.card, ...cardShadow }}
              >
                <View className="flex-row items-center mb-3">
                  <AvatarImage bg={colors.soft} name={m.name} uri={m.avatar} size={56} />
                  <View className="flex-1 ml-4">
                    <Text className="font-extrabold text-[16px]" style={{ color: colors.text }} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text className="font-bold text-[12px] mt-0.5" style={{ color: colors.accent }}>
                      {m.title}
                      {experienceLabel(m.experience) ? ` • ${experienceLabel(m.experience)}` : ''}
                    </Text>
                  </View>
                  <View className="rounded-full px-3 py-1.5" style={{ backgroundColor: '#FEF3C7' }}>
                    <Text className="font-extrabold text-[9px] tracking-wider" style={{ color: '#B45309' }}>
                      PENDING
                    </Text>
                  </View>
                </View>

                {m.specialties.length > 0 ? (
                  <View className="flex-row flex-wrap gap-2 mb-3">
                    {m.specialties.map((sp) => (
                      <View key={sp} className="rounded-full px-3 py-1.5" style={{ backgroundColor: colors.pink }}>
                        <Text className="text-[11px] font-bold" style={{ color: colors.accent }}>
                          {sp}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {m.phone || m.email ? (
                  <View className="mb-4">
                    {m.phone ? (
                      <Pressable onPress={() => callMember(m.phone!)} className="flex-row items-center mb-1.5" hitSlop={6}>
                        <Feather name="phone" size={13} color={colors.muted} />
                        <Text className="text-[13px] ml-2 font-semibold" style={{ color: colors.text }}>
                          {m.phone}
                        </Text>
                      </Pressable>
                    ) : null}
                    {m.email ? (
                      <View className="flex-row items-center">
                        <Feather name="mail" size={13} color={colors.muted} />
                        <Text className="text-[13px] ml-2" style={{ color: colors.muted }} numberOfLines={1}>
                          {m.email}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                <View className="flex-row gap-2.5">
                  <Pressable
                    onPress={() => decide(m, 'rejected')}
                    disabled={busyId === m.id}
                    className="flex-1 items-center rounded-full py-3.5"
                    style={{ backgroundColor: colors.soft, opacity: busyId === m.id ? 0.6 : 1 }}
                  >
                    <Text className="font-extrabold text-[13px]" style={{ color: colors.text }}>
                      Decline
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => decide(m, 'approved')}
                    disabled={busyId === m.id}
                    className="flex-1 flex-row items-center justify-center rounded-full py-3.5"
                    style={{ backgroundColor: colors.accent, opacity: busyId === m.id ? 0.6 : 1 }}
                  >
                    {busyId === m.id ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <>
                        <Feather name="check" size={15} color="#FFFFFF" />
                        <Text className="ml-1.5 text-white font-extrabold text-[13px]">Approve</Text>
                      </>
                    )}
                  </Pressable>
                </View>
              </View>
            ))
          )
        ) : tab === 'Top Performers' ? (
          /* ============ TOP PERFORMERS ============ */
          ranked.length === 0 || (maxRevenue === 0 && maxServices === 0) ? (
            <View className="items-center rounded-[28px] px-8 py-14" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <View
                className="h-16 w-16 rounded-full items-center justify-center mb-4"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="award" size={26} color={colors.accent} />
              </View>
              <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
                No rankings yet
              </Text>
              <Text className="text-[13px] text-center leading-[19px]" style={{ color: colors.muted }}>
                Rankings appear once bookings are marked as completed.
              </Text>
            </View>
          ) : (
            ranked.map((m, i) => (
              <View
                key={m.id}
                className="flex-row items-center rounded-[24px] p-4 mb-3"
                style={{ backgroundColor: colors.card, ...cardShadow }}
              >
                <View
                  className="h-9 w-9 rounded-full items-center justify-center mr-3"
                  style={{ backgroundColor: i === 0 ? colors.accent : colors.soft }}
                >
                  <Text
                    className="font-extrabold text-[14px]"
                    style={{ color: i === 0 ? '#FFFFFF' : colors.muted }}
                  >
                    {i + 1}
                  </Text>
                </View>
                <AvatarImage bg={colors.soft} name={m.name} uri={m.avatar} size={46} />
                <View className="flex-1 ml-3">
                  <Text className="font-extrabold text-[15px]" style={{ color: colors.text }} numberOfLines={1}>
                    {m.name}
                  </Text>
                  <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                    {statOf(m.id).services} services
                  </Text>
                </View>
                <Text className="font-black text-[15px]" style={{ color: colors.accent }}>
                  {formatINR(statOf(m.id).revenue)}
                </Text>
              </View>
            ))
          )
        ) : roster.length === 0 ? (
          /* ============ EMPTY ROSTER ============ */
          <View className="items-center rounded-[28px] px-8 py-14" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <View
              className="h-16 w-16 rounded-full items-center justify-center mb-4"
              style={{ backgroundColor: colors.pink }}
            >
              <MaterialCommunityIcons name="content-cut" size={26} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
              No barbers yet
            </Text>
            <Text className="text-[13px] text-center leading-[19px]" style={{ color: colors.muted }}>
              Barbers appear here once they pick your shop while signing up and you approve their request.
            </Text>
          </View>
        ) : (
          /* ============ ALL STAFF ============ */
          roster.map((m) => (
            <View
              key={m.id}
              className="rounded-[28px] p-5 mb-4"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <View className="flex-row items-center mb-3.5">
                <AvatarImage bg={colors.soft} name={m.name} uri={m.avatar} size={58} />
                <View className="flex-1 ml-4 mr-2">
                  <Text className="font-extrabold text-[16px]" style={{ color: colors.text }} numberOfLines={1}>
                    {m.name}
                  </Text>
                  <Text className="font-bold text-[12px] mt-0.5" style={{ color: colors.accent }} numberOfLines={1}>
                    {m.title}
                    {experienceLabel(m.experience) ? ` • ${experienceLabel(m.experience)}` : ''}
                  </Text>

                  {m.id === bestPerformerId || m.id === topEarnerId ? (
                    <View className="flex-row gap-1.5 mt-1.5">
                      {m.id === bestPerformerId ? (
                        <View className="flex-row items-center rounded-full px-2.5 py-1" style={{ backgroundColor: colors.pink }}>
                          <Feather name="award" size={10} color={colors.accent} />
                          <Text className="font-extrabold text-[9px] ml-1" style={{ color: colors.accent }}>
                            BEST PERFORMER
                          </Text>
                        </View>
                      ) : null}
                      {m.id === topEarnerId ? (
                        <View className="flex-row items-center rounded-full px-2.5 py-1" style={{ backgroundColor: '#FEF3C7' }}>
                          <Feather name="trending-up" size={10} color="#B45309" />
                          <Text className="font-extrabold text-[9px] ml-1" style={{ color: '#B45309' }}>
                            TOP EARNER
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                <View className="flex-row items-center gap-2">
                  <Pressable
                    onPress={() => confirmRemove(m)}
                    disabled={busyId === m.id}
                    className="h-10 w-10 rounded-full items-center justify-center"
                    style={{ backgroundColor: colors.pink, opacity: busyId === m.id ? 0.6 : 1 }}
                  >
                    <Feather name="trash-2" size={15} color={colors.accent} />
                  </Pressable>
                </View>
              </View>

              <StatsRow member={m} />

              <Pressable
                onPress={() => openHistory(m)}
                className="flex-row items-center justify-center rounded-full py-3 mt-3"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="clock" size={13} color={colors.text} />
                <Text className="font-bold text-[12px] ml-1.5" style={{ color: colors.text }}>
                  View history
                </Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>

      {/* BARBER HISTORY MODAL */}
      <Modal
        visible={!!historyFor}
        transparent
        animationType="slide"
        onRequestClose={() => setHistoryFor(null)}
      >
        <View className="flex-1 justify-end">
          <Pressable onPress={() => setHistoryFor(null)} className="absolute inset-0 bg-black/50" />
          <View
            className="rounded-t-[32px] p-6 pb-8"
            style={{ backgroundColor: colors.card, maxHeight: '85%' }}
          >
            <View className="flex-row items-center justify-between mb-4">
              <View className="flex-1 mr-3">
                <Text className="font-extrabold text-[19px]" style={{ color: colors.text }} numberOfLines={1}>
                  {historyFor?.name}
                </Text>
                <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                  {historyFor?.status === 'removed' || historyFor?.status === 'left' ? 'Former team member' : 'Service history'}
                  {historyFor?.createdAt ? ` • Joined ${fmtDate(historyFor.createdAt)}` : ''}
                  {historyFor?.removedAt ? ` • Left ${fmtDate(historyFor.removedAt)}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => setHistoryFor(null)}
                className="h-9 w-9 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="x" size={18} color={colors.text} />
              </Pressable>
            </View>

            {historyFor ? <StatsRow member={historyFor} /> : null}

            <Text className="text-[11px] font-bold tracking-wider mt-5 mb-3" style={{ color: colors.muted }}>
              ALL BOOKINGS ({historyRows.length})
            </Text>

            <ScrollView showsVerticalScrollIndicator={false}>
              {historyLoading ? (
                <View className="py-10 items-center">
                  <ActivityIndicator color={colors.accent} />
                </View>
              ) : historyError ? (
                <Text className="text-[13px] py-6 text-center" style={{ color: colors.accent }}>
                  {historyError}
                </Text>
              ) : historyRows.length === 0 ? (
                <Text className="text-[13px] py-8 text-center" style={{ color: colors.muted }}>
                  No bookings recorded for this barber yet.
                </Text>
              ) : (
                historyRows.map((b: any, i: number) => {
                  const st = String(b.status ?? '');
                  const done = st === 'completed';
                  return (
                    <View
                      key={String(b.id ?? i)}
                      className="flex-row items-center py-3.5"
                      style={{ borderBottomWidth: 1, borderBottomColor: colors.border }}
                    >
                      <View className="flex-1 mr-3">
                        <Text className="font-extrabold text-[14px]" style={{ color: colors.text }} numberOfLines={1}>
                          {bkName(b)}
                        </Text>
                        <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                          {bkServices(b)}
                        </Text>
                        {bkWhen(b) ? (
                          <Text className="text-[11px] mt-0.5" style={{ color: colors.muted }}>
                            {bkWhen(b)}
                          </Text>
                        ) : null}
                      </View>
                      <View className="items-end">
                        <Text className="font-black text-[14px]" style={{ color: colors.text }}>
                          {formatINR(parsePrice(b.total_price ?? b.totalPrice))}
                        </Text>
                        <View
                          className="rounded-full px-2.5 py-1 mt-1"
                          style={{ backgroundColor: done ? '#ECFDF5' : st === 'upcoming' ? '#FEF3C7' : colors.soft }}
                        >
                          <Text
                            className="font-extrabold text-[9px] tracking-wider"
                            style={{ color: done ? '#047857' : st === 'upcoming' ? '#B45309' : colors.muted }}
                          >
                            {(st || 'booked').toUpperCase()}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}