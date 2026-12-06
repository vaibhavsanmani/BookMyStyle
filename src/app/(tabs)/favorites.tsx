import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import { reviewService } from '@/services/api';

/* ------------------------------------------------------------------ */
/* Config + helpers                                                    */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
type Colors = Record<string, string>;

type SavedShop = {
  id: string;
  name: string;
  address: string;
  image: string | null;
  rating: number;
  reviews: number;
  minPrice: number | null;
  status: { open: boolean; label: string } | null;
};

const toMinutes = (t: string) => {
  const [h, m] = String(t).split(':');
  return parseInt(h, 10) * 60 + parseInt(m ?? '0', 10);
};

const formatClock = (t: string) => {
  const mins = toMinutes(t);
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const p = h24 >= 12 ? 'PM' : 'AM';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}:${String(m).padStart(2, '0')} ${p}`;
};

// opens_at / closes_at ("HH:MM:SS") and active_days (0 = Mon ... 6 = Sun)
const getOpenStatus = (s: any) => {
  if (!s.opens_at || !s.closes_at) return null;
  const now = new Date();
  const today = (now.getDay() + 6) % 7;
  const days: number[] = Array.isArray(s.active_days) ? s.active_days : [0, 1, 2, 3, 4, 5, 6];
  const open = toMinutes(s.opens_at);
  const close = toMinutes(s.closes_at);
  const cur = now.getHours() * 60 + now.getMinutes();

  if (!days.includes(today)) return { open: false, label: 'Closed today' };
  const isOpen = close > open ? cur >= open && cur < close : cur >= open || cur < close;
  if (isOpen) return { open: true, label: `Open · closes ${formatClock(s.closes_at)}` };
  if (cur < open) return { open: false, label: `Opens ${formatClock(s.opens_at)}` };
  return { open: false, label: 'Closed now' };
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function FavoritesScreen() {
  const { isDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    accent: '#BD003D',
  };

  const cardShadow = {
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  } as const;

  const [shops, setShops] = useState<SavedShop[]>([]);
  const [loggedIn, setLoggedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBanner = (type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 3200);
  };

  useEffect(
    () => () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    },
    []
  );

  /* ---- load saved shops ---- */
  const loadFavorites = useCallback(async () => {
    setLoadError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        setLoggedIn(false);
        setShops([]);
        return;
      }
      setLoggedIn(true);

      const { data: favs, error } = await supabase
        .from('favorites')
        .select('shop_id,created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (error) throw error;

      const ids = (favs ?? []).map((f: any) => String(f.shop_id));
      if (ids.length === 0) {
        setShops([]);
        return;
      }

      const [shopRes, serviceRes] = await Promise.all([
        supabase.from('shops').select('*').in('id', ids),
        supabase.from('shop_services').select('shop_id,price').in('shop_id', ids),
      ]);
      if (shopRes.error) throw shopRes.error;

      const minPrice: Record<string, number> = {};
      (serviceRes.data ?? []).forEach((sv: any) => {
        const p = Number(sv.price);
        const key = String(sv.shop_id);
        if (!isNaN(p) && (minPrice[key] === undefined || p < minPrice[key])) minPrice[key] = p;
      });

      const byId: Record<string, any> = {};
      (shopRes.data ?? []).forEach((s: any) => {
        byId[String(s.id)] = s;
      });

      // keep "most recently saved first"
      const ordered = ids.map((id) => byId[id]).filter(Boolean);

      const mapped: SavedShop[] = await Promise.all(
        ordered.map(async (s: any) => {
          const { data: revs } = await reviewService.getReviews(String(s.id));
          const list = Array.isArray(revs) ? revs : [];
          const avg =
            list.length > 0
              ? list.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / list.length
              : 0;

          return {
            id: String(s.id),
            name: s.name,
            address: s.address ?? '',
            image: s.image_url ?? s.cover_image_url ?? s.image_urls?.[0] ?? null,
            rating: Math.round(avg * 10) / 10,
            reviews: list.length,
            minPrice: minPrice[String(s.id)] ?? null,
            status: getOpenStatus(s),
          };
        })
      );
      setShops(mapped);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Favorites load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load your saved shops.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await loadFavorites();
        if (active) setIsLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [loadFavorites])
  );

  const onRefresh = async () => {
    setIsRefreshing(true);
    await loadFavorites();
    setIsRefreshing(false);
  };

  /* ---- remove (optimistic, rolled back if it fails) ---- */
  const removeFavorite = async (shop: SavedShop) => {
    const previous = shops;
    setShops((prev) => prev.filter((s) => s.id !== shop.id));

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const { error } = user
      ? await supabase.from('favorites').delete().eq('user_id', user.id).eq('shop_id', shop.id)
      : { error: { message: 'You are logged out.' } };

    if (error) {
      setShops(previous);
      showBanner('error', error.message ?? 'Could not remove this shop.');
      return;
    }
    showBanner('success', `${shop.name} removed from saved shops.`);
  };

  const openShop = (shop: SavedShop) =>
    router.push({ pathname: '/slot', params: { shopId: shop.id, shopName: shop.name } });

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-end justify-between mt-0.5">
          <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
            Saved Shops
          </Text>
          {shops.length > 0 ? (
            <View className="rounded-full px-3 py-1.5 mb-1" style={{ backgroundColor: colors.pink }}>
              <Text className="font-extrabold text-[12px]" style={{ color: colors.accent }}>
                {shops.length} saved
              </Text>
            </View>
          ) : null}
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
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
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
              Loading your saved shops...
            </Text>
          </View>
        ) : loadError ? (
          <View
            className="rounded-2xl p-5 items-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="wifi-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load saved shops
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
        ) : !loggedIn ? (
          <View className="flex-1 items-center justify-center px-6 py-16">
            <View
              className="h-20 w-20 rounded-full items-center justify-center mb-5"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="lock" size={30} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[20px] mb-1.5 text-center" style={{ color: colors.text }}>
              Log in to see saved shops
            </Text>
            <Text className="text-[14px] text-center leading-[21px]" style={{ color: colors.muted }}>
              Your favorite barbershops are saved to your account so you can rebook in one tap.
            </Text>
            <Pressable
              onPress={() => router.push('/login')}
              className="flex-row items-center rounded-full px-7 py-4 mt-6 active:opacity-90"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-extrabold text-[14px] mr-2">Log In</Text>
              <Feather name="arrow-right" size={16} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : shops.length === 0 ? (
          <View className="flex-1 items-center justify-center px-6 py-16">
            <View
              className="h-20 w-20 rounded-full items-center justify-center mb-5"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="heart" size={32} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[20px] mb-1.5 text-center" style={{ color: colors.text }}>
              No Saved Shops Yet
            </Text>
            <Text className="text-[14px] text-center leading-[21px]" style={{ color: colors.muted }}>
              Tap the heart icon on any barber shop profile to save it here for quick 1-tap rebooking.
            </Text>
            <Pressable
              onPress={() => router.push('/(tabs)')}
              className="flex-row items-center rounded-full px-7 py-4 mt-6 active:opacity-90"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-extrabold text-[14px] mr-2">Explore Shops</Text>
              <Feather name="arrow-right" size={16} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : (
          shops.map((shop) => (
            <Pressable
              key={shop.id}
              onPress={() => openShop(shop)}
              className="flex-row rounded-[26px] p-3 mb-3.5 active:opacity-95"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              {/* photo */}
              <View className="rounded-[18px] overflow-hidden" style={{ width: 104, height: 124 }}>
                {shop.image ? (
                  <Image source={{ uri: shop.image }} className="w-full h-full" resizeMode="cover" />
                ) : (
                  <View
                    className="w-full h-full items-center justify-center"
                    style={{ backgroundColor: colors.soft }}
                  >
                    <MaterialCommunityIcons name="storefront-outline" size={30} color={colors.muted} />
                  </View>
                )}
              </View>

              {/* details */}
              <View className="flex-1 ml-3.5 justify-between">
                <View>
                  <View className="flex-row items-start justify-between">
                    <Text
                      className="flex-1 mr-2 font-extrabold text-[16px]"
                      style={{ color: colors.text }}
                      numberOfLines={1}
                    >
                      {shop.name}
                    </Text>
                    <Pressable
                      onPress={() => removeFavorite(shop)}
                      hitSlop={10}
                      className="h-8 w-8 rounded-full items-center justify-center"
                      style={{ backgroundColor: colors.pink }}
                    >
                      <Ionicons name="heart" size={16} color="#EF4444" />
                    </Pressable>
                  </View>

                  <View className="flex-row items-center mt-1">
                    <Feather name="map-pin" size={11} color={colors.muted} />
                    <Text
                      className="flex-1 text-[12px] ml-1.5"
                      style={{ color: colors.muted }}
                      numberOfLines={1}
                    >
                      {shop.address || 'Address not provided'}
                    </Text>
                  </View>

                  <View className="flex-row items-center mt-2">
                    <Ionicons name="star" size={13} color={shop.reviews > 0 ? '#F59E0B' : colors.muted} />
                    <Text className="font-extrabold text-[12px] ml-1" style={{ color: colors.text }}>
                      {shop.reviews > 0 ? shop.rating.toFixed(1) : 'New'}
                    </Text>
                    {shop.reviews > 0 ? (
                      <Text className="text-[11px] ml-1" style={{ color: colors.muted }}>
                        ({shop.reviews})
                      </Text>
                    ) : null}
                    {shop.minPrice != null ? (
                      <Text className="font-bold text-[12px] ml-3" style={{ color: colors.accent }}>
                        From {CURRENCY}
                        {shop.minPrice}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View className="flex-row items-center justify-between mt-2">
                  {shop.status ? (
                    <View className="flex-row items-center flex-shrink mr-2">
                      <View
                        className="h-2 w-2 rounded-full mr-1.5"
                        style={{ backgroundColor: shop.status.open ? '#10B981' : colors.muted }}
                      />
                      <Text
                        className="font-semibold text-[11px] flex-shrink"
                        style={{
                          color: shop.status.open
                            ? isDarkMode
                              ? '#6EE7B7'
                              : '#047857'
                            : colors.muted,
                        }}
                        numberOfLines={1}
                      >
                        {shop.status.label}
                      </Text>
                    </View>
                  ) : (
                    <View />
                  )}

                  <Pressable
                    onPress={() => openShop(shop)}
                    className="flex-row items-center rounded-full px-4 py-2 active:opacity-90"
                    style={{ backgroundColor: colors.accent }}
                  >
                    <Text className="text-white font-extrabold text-[12px]">Book</Text>
                    <Feather name="arrow-right" size={12} color="#FFFFFF" style={{ marginLeft: 4 }} />
                  </Pressable>
                </View>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}