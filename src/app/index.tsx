import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import AnimatedSplash from '@/components/AnimatedSplash';

/* ------------------------------------------------------------------ */
/* Settings you can change                                             */
/* ------------------------------------------------------------------ */

// Turn on once online payments are live. It changes the wording of the payment pill and perks.
const ONLINE_PAYMENTS_ENABLED = false;

// Legal pages: leave '' to hide the link until you have a page for it.
const PRIVACY_URL = '';
const TERMS_URL = '';

const APP_TIMEZONE = 'Asia/Kolkata';
const REFRESH_EVERY_MS = 60 * 1000;

// shown only when no shop has a photo yet
const FALLBACK_HERO =
  'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?q=85&w=1200&auto=format&fit=crop';

/* ------------------------------------------------------------------ */
/* Types + helpers                                                     */
/* ------------------------------------------------------------------ */

type Featured = { id: string; name: string; image: string | null };

type Overview = {
  stats: {
    bookings_last_hour: number;
    bookings_today: number;
    reviews_count: number;
    avg_rating: number | null;
    shops_count: number;
    barbers_count: number;
  };
  top_services: { name: string; shops: number; hot: boolean }[];
  featured: Featured | null;
  city: string | null;
  areas: string[] | null;
};

type Me = { name: string; role: string };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const shortCount = (n: number) => (n >= 1000 ? `${Math.floor(n / 1000)}k+` : String(n));

const portalRoute = (role: string) =>
  role === 'owner' ? '/(owner)/dashboard' : role === 'barber' ? '/(employee)/schedule' : '/(tabs)';

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function WelcomeLandingScreen() {
  const { isDarkMode } = useTheme();
  const { width } = useWindowDimensions();

  const c = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F6F1F1',
    chip: isDarkMode ? '#2A2A2E' : '#EFEAEA',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    accent: '#BD003D',
    accentSoft: isDarkMode ? '#3A1522' : '#FCE0E6',
  };

  const shadow = {
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
  } as const;

  /* ---- state ---- */
  const [activeSession, setActiveSession] = useState<any>(null);
  const [activeRole, setActiveRole] = useState<string>('customer');

  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          setActiveSession(session);
          const { data: profile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', session.user.id)
            .maybeSingle();
          const role = profile?.role || session.user.user_metadata?.role || 'customer';
          setActiveRole(role);
        }
      } catch {}
    })();
  }, []);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [deviceCity, setDeviceCity] = useState<string | null>(null);
  const [heroFailed, setHeroFailed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [allShops, setAllShops] = useState<{ id: string; name: string; address: string }[]>([]);
  const [checkingSession, setCheckingSession] = useState(true);

  const loadShops = useCallback(async () => {
    try {
      const { data } = await supabase.from('shops').select('id,name,address').limit(20);
      if (data) setAllShops(data.map((s: any) => ({ id: String(s.id), name: s.name, address: s.address || 'Kolhapur' })));
    } catch {}
  }, []);

  const matchingShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allShops.filter((s) => s.name.toLowerCase().includes(q) || s.address.toLowerCase().includes(q));
  }, [allShops, searchQuery]);

  /* ---- data ---- */
  const loadOverview = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_home_overview', { p_tz: APP_TIMEZONE });
      if (!error && data) {
        setOverview(data as Overview);
      }
    } catch (e) {}
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setMe(null);
        return;
      }
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name,role')
        .eq('id', session.user.id)
        .maybeSingle();
      setMe({
        name: profile?.full_name || session.user.email || 'there',
        role: profile?.role || 'customer',
      });
    } catch {
      setMe(null);
    }
  }, []);

  // the landing page never asks for location; it only uses it when already allowed
  const loadDeviceCity = useCallback(async () => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return;
      const last = await Location.getLastKnownPositionAsync();
      if (!last) return;
      const [a] = await Location.reverseGeocodeAsync(last.coords);
      setDeviceCity(a?.city ?? a?.subregion ?? null);
    } catch {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          const user = session?.user;
          if (user && active) {
            const { data: profile } = await supabase
              .from('profiles')
              .select('role')
              .eq('id', user.id)
              .maybeSingle();
            let role = profile?.role || user.user_metadata?.role;
            if (!role || role === 'customer') {
              const { data: shop } = await supabase
                .from('shops')
                .select('id')
                .eq('owner_id', user.id)
                .limit(1)
                .maybeSingle();
              if (shop) role = 'owner';
            }
            if (role === 'owner') {
              router.replace('/(owner)/dashboard' as any);
              return;
            } else if (role === 'barber') {
              router.replace('/(employee)/schedule' as any);
              return;
            } else {
              router.replace('/(tabs)' as any);
              return;
            }
          }
        } catch {}

        if (active) {
          setCheckingSession(false);
        }

        await Promise.all([loadOverview(), loadSession(), loadDeviceCity(), loadShops()]);
        if (active) setLoading(false);
      })();
      const timer = setInterval(loadOverview, REFRESH_EVERY_MS);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, [loadOverview, loadSession, loadDeviceCity, loadShops])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadOverview(), loadSession(), loadDeviceCity(), loadShops()]);
    setRefreshing(false);
  };

  /* ---- derived copy ---- */
  const stats = overview?.stats;
  const city = overview?.city ?? deviceCity;
  const areas = overview?.areas ?? [];
  const services = overview?.top_services ?? [];
  const heroUri = !heroFailed && overview?.featured?.image ? overview.featured.image : FALLBACK_HERO;

  const subtitle = city
    ? `Serving ${city}'s finest salons & barbers${
        areas.length ? ` • ${areas.slice(0, 3).join(' • ')}` : ''
      }. Reserve your chair in seconds.`
    : 'Find top-rated salons & barbers and reserve your chair in seconds.';

  const searchTitle = city ? `Where in ${city}?` : 'Where to?';
  const searchSub = areas.length
    ? `${areas.slice(0, 4).join(', ')}${areas.length > 4 ? '…' : ''}`
    : 'Search salons & barbers near you';

  const perks = [
    {
      id: 'pay',
      icon: 'credit-card-outline' as const,
      title: ONLINE_PAYMENTS_ENABLED ? 'Pay Online or at Chair' : 'Pay at Chair',
      subtitle: 'UPI, cash & cards',
    },
    {
      id: 'confirm',
      icon: 'check-decagram-outline' as const,
      title: 'Instant Confirmation',
      subtitle: 'No queue waiting',
    },
  ];

  const steps = [
    {
      id: 's1',
      title: 'Pick Stylist & Slot',
      description:
        stats && stats.shops_count > 0
          ? `Choose from ${plural(stats.shops_count, 'shop')}${city ? ` in ${city}` : ''} and book the barber and time you like.`
          : 'Choose a shop, a barber and a time that suits you.',
    },
    {
      id: 's2',
      title: 'Instant Chair Lock',
      description: 'Zero advance deposit. Your chair is held for your slot.',
    },
    {
      id: 's3',
      title: 'Enjoy & Pay Directly',
      description: ONLINE_PAYMENTS_ENABLED
        ? 'Pay online when you book, or settle at the chair with UPI, card or cash.'
        : 'Settle up via UPI, card or cash right at the chair once you are delighted.',
    },
  ];

  const footerPlaces = [city, ...areas.slice(0, 3)].filter(Boolean).join(' • ');
  const firstName = me?.name?.split(' ')[0] ?? '';
  const isPro = me?.role === 'owner' || me?.role === 'barber';

  const heroHeight = Math.min((width - 36) * 1.02, 560);

  /* ---- navigation ---- */
  const goSearch = (q: string) => {
    if (!me) {
      router.push('/login');
      return;
    }
    if (me.role === 'owner') {
      router.replace('/(owner)/dashboard' as any);
      return;
    }
    if (me.role === 'barber') {
      router.replace('/(employee)/schedule' as any);
      return;
    }
    router.push({ pathname: '/(tabs)', params: { q, t: String(Date.now()) } } as any);
  };

  const goFilters = () => {
    if (!me) {
      router.push('/login');
      return;
    }
    if (me.role === 'owner') {
      router.replace('/(owner)/dashboard' as any);
      return;
    }
    if (me.role === 'barber') {
      router.replace('/(employee)/schedule' as any);
      return;
    }
    router.push({ pathname: '/(tabs)', params: { filters: '1', t: String(Date.now()) } } as any);
  };

  const openUrl = (url: string) => Linking.openURL(url).catch(() => {});

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const chipBox = (label: string, onPress: () => void, key?: string) => (
    <Pressable
      key={key ?? label}
      onPress={onPress}
      className="rounded-full active:opacity-80"
      style={{ backgroundColor: c.soft, paddingHorizontal: 14, paddingVertical: 9, marginRight: 8, marginBottom: 8 }}
    >
      <Text style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );

  if (checkingSession) {
    return <AnimatedSplash onFinish={() => setCheckingSession(false)} />;
  }

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: c.background }}>
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 36 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={c.accent}
            colors={[c.accent]}
          />
        }
      >
        {activeSession ? (
          <Pressable
            onPress={() => router.push(portalRoute(activeRole) as any)}
            className="flex-row items-center justify-between px-4 py-3.5 mb-4 rounded-2xl active:opacity-95"
            style={{ backgroundColor: c.accent, ...shadow }}
          >
            <View className="flex-row items-center flex-1 mr-3">
              <MaterialCommunityIcons name="account-check-outline" size={20} color="#FFFFFF" />
              <Text className="text-white font-extrabold text-[14px] ml-2.5" numberOfLines={1}>
                You're logged in. Open your Dashboard →
              </Text>
            </View>
            <Feather name="arrow-right" size={18} color="#FFFFFF" />
          </Pressable>
        ) : null}

        {/* ================= HERO ================= */}
        <View
          className="overflow-hidden"
          style={{ height: heroHeight, borderRadius: 32, backgroundColor: '#27272A', marginTop: 12, ...shadow }}
        >
          <Image
            source={{ uri: heroUri }}
            resizeMode="cover"
            onError={() => setHeroFailed(true)}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
          {/* shade: lighter at the top, darker where the text sits */}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.14)' }} />
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%', backgroundColor: 'rgba(0,0,0,0.38)' }} />
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '34%', backgroundColor: 'rgba(0,0,0,0.3)' }} />

          {/* top pills */}
          <View className="flex-row items-center justify-end" style={{ padding: 14 }}>

            {stats && stats.shops_count > 0 ? (
              <View
                className="flex-row items-center rounded-full"
                style={{ backgroundColor: 'rgba(30,30,30,0.82)', paddingHorizontal: 12, paddingVertical: 8, marginLeft: 8 }}
              >
                <MaterialCommunityIcons name="check-decagram-outline" size={16} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13, marginLeft: 6 }} numberOfLines={1}>
                  {plural(stats.shops_count, 'Studio')}
                </Text>
              </View>
            ) : null}
          </View>

          {/* bottom copy */}
          <View style={{ position: 'absolute', left: 20, right: 20, bottom: 58 }}>

            <Text
              style={{
                color: '#FFFFFF',
                fontWeight: '800',
                fontSize: Math.min(width * 0.095, 42),
                lineHeight: Math.min(width * 0.108, 48),
                letterSpacing: -0.5,
              }}
            >
              Self-Care & Style,{'\n'}All in One Place.
            </Text>

            <Text
              numberOfLines={2}
              style={{ color: 'rgba(255,255,255,0.88)', fontSize: 14, lineHeight: 21, marginTop: 8 }}
            >
              {subtitle}
            </Text>
          </View>
        </View>

        {/* ================= SEARCH CARD (Inline Search & Dropdown) ================= */}
        <View
          className="rounded-[28px]"
          style={{
            backgroundColor: c.card,
            marginTop: -36,
            marginHorizontal: 0,
            padding: 14,
            zIndex: 5,
            ...shadow,
          }}
        >
          <View className="flex-row items-center">
            <View
              className="items-center justify-center"
              style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.accent }}
            >
              <Feather name="search" size={20} color="#FFFFFF" />
            </View>

            <View style={{ flex: 1, marginHorizontal: 12 }}>
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search shops, areas, services..."
                placeholderTextColor={c.muted}
                className="font-extrabold text-[16px] p-0"
                style={{ color: c.text }}
                autoCorrect={false}
              />
              {searchQuery.trim().length === 0 ? (
                <Text style={{ color: c.muted, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                  {searchSub}
                </Text>
              ) : null}
            </View>

            {searchQuery.length > 0 ? (
              <Pressable onPress={() => setSearchQuery('')} hitSlop={8} className="p-1 mr-1">
                <Feather name="x" size={18} color={c.muted} />
              </Pressable>
            ) : null}

            <Pressable
              onPress={goFilters}
              hitSlop={8}
              className="items-center justify-center"
              style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: c.chip }}
            >
              <MaterialCommunityIcons name="tune-variant" size={20} color={c.text} />
            </Pressable>
          </View>

          {/* SIMPLE DROPDOWN OF AVAILABLE SHOPS */}
          {searchQuery.trim().length > 0 ? (
            <View className="mt-3 pt-3 border-t" style={{ borderTopColor: c.border }}>
              {matchingShops.length > 0 ? (
                matchingShops.slice(0, 5).map((s: any) => (
                  <Pressable
                    key={s.id}
                    onPress={() => {
                      setSearchQuery(s.name);
                    }}
                    className="flex-row items-center justify-between p-3 rounded-2xl active:opacity-80 mb-1.5"
                    style={{ backgroundColor: c.soft }}
                  >
                    <View className="flex-row items-center flex-1 mr-2">
                      <MaterialCommunityIcons name="storefront-outline" size={18} color={c.accent} />
                      <View className="ml-2.5 flex-1">
                        <Text className="font-extrabold text-[14px]" style={{ color: c.text }} numberOfLines={1}>
                          {s.name}
                        </Text>
                        <Text className="text-[11px]" style={{ color: c.muted }} numberOfLines={1}>
                          {s.address}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                ))
              ) : (
                <View className="p-3 items-center">
                  <Text className="text-[12px] font-semibold" style={{ color: c.muted }}>
                    No shops matching "{searchQuery}"
                  </Text>
                </View>
              )}
            </View>
          ) : null}
        </View>

        {/* ================= CTA STACK ================= */}
        <Pressable
          onPress={() => (me ? router.replace(portalRoute(me.role) as any) : router.push('/register'))}
          className="flex-row items-center justify-center rounded-full active:opacity-90"
          style={{
            height: 60,
            backgroundColor: c.accent,
            marginTop: 18,
            elevation: 5,
            shadowColor: c.accent,
            shadowOpacity: 0.28,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 5 },
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '800', marginRight: 10 }}>
            {me ? `Continue as ${firstName}` : 'Sign Up to Get Started'}
          </Text>
          <Feather name="arrow-right" size={20} color="#FFFFFF" />
        </Pressable>

        <Pressable
          onPress={() => (me ? router.push('/(tabs)') : router.push('/login'))}
          className="items-center justify-center rounded-full active:opacity-90"
          style={{ height: 52, backgroundColor: c.card, marginTop: 12, ...shadow, elevation: 2 }}
        >
          <Text style={{ color: c.text, fontSize: 15, fontWeight: '700' }}>
            {me ? 'Explore Barbers' : 'Log In to Your Account'}
          </Text>
        </Pressable>

        {/* ================= PRO CARD ================= */}
        {!isPro ? (
          <View className="rounded-[28px]" style={{ backgroundColor: c.card, marginTop: 18, padding: 22, ...shadow, elevation: 2 }}>
            <View className="flex-row items-start">
              <MaterialCommunityIcons name="storefront-outline" size={28} color={c.accent} style={{ marginTop: 2 }} />
              <Text style={{ flex: 1, color: c.text, fontWeight: '800', fontSize: 21, lineHeight: 27, marginLeft: 12 }}>
                Are you a Salon Owner or Barber?
              </Text>
            </View>

            <Text style={{ color: c.muted, fontSize: 14, lineHeight: 21, marginTop: 8, marginBottom: 6 }}>
              {stats && (stats.shops_count > 0 || stats.barbers_count > 0)
                ? `Join ${plural(stats.shops_count, 'shop')} and ${plural(stats.barbers_count, 'barber')} already on BookMyStyle. Fill chairs with zero upfront platform fees.`
                : 'Register your shop or join an existing roster. Fill chairs with zero upfront platform fees.'}
            </Text>

            {(
              [
                {
                  key: 'owner',
                  icon: 'office-building-outline',
                  title: 'Shop & Salon Owner',
                  sub: 'Register shop & manage chairs',
                  go: () => router.push('/shop-setup'),
                },
                {
                  key: 'barber',
                  icon: 'content-cut',
                  title: 'Barber & Stylist',
                  sub:
                    stats && stats.shops_count > 0
                      ? `Join one of ${plural(stats.shops_count, 'shop')}`
                      : 'Join an existing shop roster',
                  go: () => router.push('/barber-setup'),
                },
              ] as const
            ).map((r) => (
              <Pressable
                key={r.key}
                onPress={r.go}
                className="flex-row items-center rounded-2xl active:opacity-90"
                style={{ backgroundColor: c.soft, padding: 14, marginTop: 12 }}
              >
                <View
                  className="items-center justify-center"
                  style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.card }}
                >
                  <MaterialCommunityIcons name={r.icon} size={22} color={c.text} />
                </View>
                <View style={{ flex: 1, marginLeft: 14 }}>
                  <Text style={{ color: c.text, fontWeight: '800', fontSize: 16 }}>{r.title}</Text>
                  <Text style={{ color: c.muted, fontSize: 12, marginTop: 1 }} numberOfLines={1}>
                    {r.sub}
                  </Text>
                </View>
                <Feather name="chevron-right" size={20} color={c.muted} />
              </Pressable>
            ))}

            <View
              className="flex-row items-center justify-start"
              style={{ marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: c.border }}
            >
              <Pressable onPress={() => router.push('/login')} hitSlop={8}>
                <Text style={{ color: c.text, fontSize: 12, fontWeight: '800' }}>
                  Already a partner? <Text style={{ color: c.accent }}>Log in</Text>
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {loading ? null : <View style={{ height: 16 }} />}
      </ScrollView>
    </SafeAreaView>
  );
}