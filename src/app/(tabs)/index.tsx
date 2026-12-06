import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  LayoutAnimation,
  Linking,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TextInput,
  UIManager,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import { shopService, reviewService } from '@/services/api';

/* ------------------------------------------------------------------ */
/* Config + types                                                      */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
const AD_AUTOPLAY_MS = 5000;
const AD_HEIGHT = 226;
const NEW_CATEGORY_DAYS = 14;
const DESCRIPTION_PREVIEW_CHARS = 90;
const FALLBACK_SHOP_IMAGE =
  'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=800&auto=format&fit=crop';

const TYPE_FILTERS = ['ALL', 'UNISEX', 'MEN', 'WOMEN'] as const;
type TypeFilter = (typeof TYPE_FILTERS)[number];
type ShopType = 'UNISEX' | 'MEN' | 'WOMEN';
type SortBy = 'rating' | 'distance';
type OpenStatus = { open: boolean; label: string };
type Colors = Record<string, string>;

type Shop = {
  id: string;
  name: string;
  type: ShopType;
  description: string | null;
  rating: number;
  reviews: number;
  address: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  amenities: string[];
  image: string | null;
  distanceKm: number | null;
  minPrice: number | null;
  status: OpenStatus | null;
};

type Ad = {
  id: string;
  title: string;
  subtitle: string | null;
  discount_label: string | null;
  badge_text: string;
  cta_label: string;
  image_url: string | null;
  shop_id: string | null;
  target_url: string | null;
};

type QuickService = {
  id: string;
  shopId: string;
  name: string;
  price: number;
  duration: number;
  category: string;
  createdAt: number;
};

type PastShop = { shopId: string; lastDate: string };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const catIcon = (name: string): keyof typeof MaterialCommunityIcons.glyphMap => {
  const n = name.toLowerCase();
  if (n.includes('all')) return 'dots-grid';
  if (n.includes('hair') || n.includes('cut') || n.includes('style')) return 'content-cut';
  if (n.includes('beard') || n.includes('shave') || n.includes('trim')) return 'face-man-shimmer-outline';
  if (n.includes('facial') || n.includes('face') || n.includes('skin') || n.includes('tan')) return 'face-recognition';
  if (n.includes('massage') || n.includes('spa')) return 'meditation';
  if (n.includes('nail') || n.includes('mani') || n.includes('pedi')) return 'brush';
  if (n.includes('colo') || n.includes('dye')) return 'palette-outline';
  return 'star-four-points-outline';
};

const serviceMatchesCategory = (s: QuickService, category: string) => {
  const cat = category.toLowerCase();
  const sc = s.category.trim().toLowerCase();
  const sn = s.name.toLowerCase();
  if (cat === 'hair cut') return sc.includes('hair') || sc.includes('cut') || sn.includes('hair') || sn.includes('cut');
  if (cat === 'beard') return sc.includes('beard') || sc.includes('shave') || sn.includes('beard') || sn.includes('shave');
  if (cat === 'nails') return sc.includes('nail') || sn.includes('nail') || sn.includes('mani');
  if (cat === 'massage') return sc.includes('massage') || sc.includes('spa') || sn.includes('massage') || sn.includes('spa');
  return sc.includes(cat);
};

const normalizeType = (raw: any): ShopType => {
  const t = String(raw ?? '').toLowerCase();
  if (t.startsWith('wom') || t === 'female') return 'WOMEN';
  if (t.startsWith('men') || t === 'male') return 'MEN';
  return 'UNISEX';
};

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const formatDistance = (km: number) =>
  km < 1 ? `${Math.round(km * 1000)} m` : km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;

const toMinutes = (t: string) => {
  const [h, m] = t.split(':');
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
const getOpenStatus = (s: any): OpenStatus | null => {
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

const openDirections = (shop: Shop) => {
  const destination =
    shop.latitude != null && shop.longitude != null
      ? `${shop.latitude},${shop.longitude}`
      : encodeURIComponent(`${shop.name} ${shop.address}`);
  Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${destination}`).catch(() => {});
};

const callShop = (phone: string) => {
  const clean = phone.replace(/[^\d+]/g, '');
  Linking.openURL(`${Platform.OS === 'ios' ? 'telprompt:' : 'tel:'}${clean}`).catch(() => {});
};

const locality = (address: string) => address.split(',')[0]?.trim() || address;

/* ------------------------------------------------------------------ */
/* Gradient (made from thin strips: no extra package needed)           */
/* ------------------------------------------------------------------ */

type Stop = [number, string];

const hexToRgb = (hex: string) => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

const colorAt = (stops: Stop[], t: number) => {
  let lo = stops[0];
  let hi = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i][0] && t <= stops[i + 1][0]) {
      lo = stops[i];
      hi = stops[i + 1];
      break;
    }
  }
  const span = hi[0] - lo[0] || 1;
  const k = Math.min(Math.max((t - lo[0]) / span, 0), 1);
  const a = hexToRgb(lo[1]);
  const b = hexToRgb(hi[1]);
  const mix = a.map((v, i) => Math.round(v + (b[i] - v) * k));
  return `rgb(${mix[0]},${mix[1]},${mix[2]})`;
};

function VerticalGradient({ stops, steps = 64 }: { stops: Stop[]; steps?: number }) {
  const list = useMemo(
    () => Array.from({ length: steps }, (_, i) => colorAt(stops, i / (steps - 1))),
    [stops, steps]
  );
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      {list.map((c, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: c }} />
      ))}
    </View>
  );
}

// the zigzag edge where the gradient meets the white page
function Zigzag({ color, background, width }: { color: string; background: string; width: number }) {
  const count = Math.max(Math.round(width / 15), 8);
  const toothW = width / count;
  const toothH = 9;
  return (
    <View style={{ height: toothH, backgroundColor: background, flexDirection: 'row', overflow: 'hidden' }}>
      {Array.from({ length: count }).map((_, i) => (
        <View
          key={i}
          style={{
            width: 0,
            height: 0,
            borderLeftWidth: toothW / 2,
            borderRightWidth: toothW / 2,
            borderTopWidth: toothH,
            borderLeftColor: 'transparent',
            borderRightColor: 'transparent',
            borderTopColor: color,
          }}
        />
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Small shared pieces                                                 */
/* ------------------------------------------------------------------ */

function Photo({ uri, colors, className }: { uri: string | null; colors: Colors; className?: string }) {
  const [imgUri, setImgUri] = useState<string | null>(uri);

  useEffect(() => {
    setImgUri(uri);
  }, [uri]);

  return imgUri ? (
    <Image
      source={{ uri: imgUri }}
      className={className ?? 'w-full h-full'}
      resizeMode="cover"
      onError={() => setImgUri(FALLBACK_SHOP_IMAGE)}
    />
  ) : (
    <View className={`items-center justify-center ${className ?? 'w-full h-full'}`} style={{ backgroundColor: colors.pink }}>
      <MaterialCommunityIcons name="content-cut" size={34} color={colors.accent} />
    </View>
  );
}

function SectionTitle({
  title,
  subtitle,
  action,
  onAction,
  colors,
}: {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
  colors: Colors;
}) {
  return (
    <View className="flex-row items-start justify-between mb-3">
      <View className="flex-1 mr-3">
        <Text style={{ color: colors.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4 }}>{title}</Text>
        {subtitle ? (
          <Text style={{ color: colors.muted, fontSize: 13, marginTop: 2 }}>{subtitle}</Text>
        ) : null}
      </View>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '800', marginTop: 2 }}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ExploreSkeletonLoader({ isDarkMode }: { isDarkMode: boolean }) {
  const pulse = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.95, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  const bar = { backgroundColor: isDarkMode ? '#27272a' : '#ECE6E6', opacity: pulse };
  const card = {
    backgroundColor: isDarkMode ? '#18181b' : '#FFFFFF',
    borderColor: isDarkMode ? '#27272a' : '#F0E8E8',
    borderWidth: 1,
  };

  return (
    <View>
      <Animated.View style={[{ height: 22, width: 130, borderRadius: 8, marginBottom: 14 }, bar]} />
      <View className="flex-row" style={{ gap: 10 }}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={[{ flex: 1, borderRadius: 22, padding: 10 }, card]}>
            <Animated.View style={[{ height: 84, borderRadius: 14, marginBottom: 10 }, bar]} />
            <Animated.View style={[{ height: 12, width: '70%', borderRadius: 6, marginBottom: 6 }, bar]} />
            <Animated.View style={[{ height: 10, width: '50%', borderRadius: 6, marginBottom: 12 }, bar]} />
            <Animated.View style={[{ height: 30, borderRadius: 12 }, bar]} />
          </View>
        ))}
      </View>
      <Animated.View style={[{ height: 22, width: 190, borderRadius: 8, marginTop: 26, marginBottom: 14 }, bar]} />
      <Animated.View style={[{ height: 150, borderRadius: 22 }, bar]} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Ad hero (sits on the gradient)                                      */
/* ------------------------------------------------------------------ */

function AdHero({
  ads,
  shopFor,
  onPressAd,
  onSeen,
  colors,
}: {
  ads: Ad[];
  shopFor: (shopId: string | null) => Shop | null;
  onPressAd: (ad: Ad) => void;
  onSeen: (ad: Ad) => void;
  colors: Colors;
}) {
  const { width } = useWindowDimensions();
  const scrollRef = useRef<any>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  // a new list (for example a different category) starts from the first ad
  useEffect(() => {
    setIndex(0);
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [ads]);

  // count a view the first time each ad is shown
  useEffect(() => {
    if (ads[index]) onSeen(ads[index]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, ads]);

  // autoplay
  useEffect(() => {
    if (ads.length < 2 || paused) return;
    const timer = setInterval(() => {
      setIndex((prev) => {
        const next = (prev + 1) % ads.length;
        scrollRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, AD_AUTOPLAY_MS);
    return () => clearInterval(timer);
  }, [ads.length, paused, width]);

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
    setPaused(false);
  };

  return (
    <View>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => setPaused(true)}
        onMomentumScrollEnd={onMomentumEnd}
        scrollEventThrottle={16}
      >
        {ads.map((ad) => {
          const shop = shopFor(ad.shop_id);
          const openNow = shop?.status?.open === true;
          const cardLabel = ad.discount_label || 'Salon Chair';

          return (
            <Pressable key={ad.id} onPress={() => onPressAd(ad)} style={{ width, height: AD_HEIGHT }}>
              {/* text */}
              <View style={{ position: 'absolute', left: 20, top: 14, width: width * 0.6 }}>
                <View className="flex-row items-center">
                  <MaterialCommunityIcons name="timer-outline" size={13} color={colors.accent} />
                  <Text
                    style={{
                      color: colors.accent,
                      fontSize: 11,
                      fontWeight: '800',
                      letterSpacing: 0.6,
                      marginLeft: 5,
                      flexShrink: 1,
                    }}
                    numberOfLines={1}
                  >
                    {String(ad.badge_text || 'SPONSORED').toUpperCase()}
                  </Text>
                </View>

                <Text
                  style={{
                    color: colors.maroon,
                    fontSize: 23,
                    lineHeight: 27,
                    fontWeight: '800',
                    letterSpacing: -0.4,
                    marginTop: 8,
                  }}
                  numberOfLines={2}
                >
                  {ad.title}
                </Text>

                {ad.subtitle ? (
                  <Text
                    style={{ color: colors.maroon, opacity: 0.8, fontSize: 14, lineHeight: 19, marginTop: 6 }}
                    numberOfLines={2}
                  >
                    {ad.subtitle}
                  </Text>
                ) : null}

                <View
                  className="flex-row items-center self-start"
                  style={{
                    backgroundColor: colors.accent,
                    borderRadius: 12,
                    paddingHorizontal: 16,
                    height: 40,
                    marginTop: 14,
                    elevation: 4,
                    shadowColor: colors.accent,
                    shadowOpacity: 0.3,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 4 },
                  }}
                >
                  <MaterialCommunityIcons name="seat-outline" size={17} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800', marginLeft: 8 }}>
                    {ad.cta_label}
                  </Text>
                </View>
              </View>

              {/* NOW OPEN tag (only when the ad's shop is open right now) */}
              {openNow ? (
                <View
                  style={{
                    position: 'absolute',
                    top: 14,
                    right: 20,
                    backgroundColor: colors.accent,
                    borderRadius: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', lineHeight: 12, textAlign: 'center' }}>
                    NOW{'\n'}OPEN
                  </Text>
                </View>
              ) : null}

              {/* illustration */}
              <View style={{ position: 'absolute', right: 18, top: 58, width: 150, height: 150 }} pointerEvents="none">
                <View
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 0,
                    width: 104,
                    height: 124,
                    borderRadius: 18,
                    backgroundColor: '#FFFFFF',
                    alignItems: 'center',
                    paddingTop: 8,
                    elevation: 6,
                    shadowColor: '#000',
                    shadowOpacity: 0.14,
                    shadowRadius: 10,
                    shadowOffset: { width: 0, height: 5 },
                  }}
                >
                  <View style={{ backgroundColor: colors.accent, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '800' }} numberOfLines={1}>
                      {cardLabel}
                    </Text>
                  </View>

                  {ad.image_url ? (
                    <Image
                      source={{ uri: ad.image_url }}
                      style={{ width: 84, height: 60, borderRadius: 12, marginTop: 8 }}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={{
                        width: 54,
                        height: 54,
                        borderRadius: 27,
                        backgroundColor: '#FDECEF',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginTop: 10,
                      }}
                    >
                      <MaterialCommunityIcons name="seat-outline" size={28} color={colors.accent} />
                    </View>
                  )}

                  <Text
                    style={{ color: '#1B1C1C', fontSize: 10, fontWeight: '800', marginTop: 8, paddingHorizontal: 6 }}
                    numberOfLines={1}
                  >
                    {shop?.name ?? 'BarberFlow'}
                  </Text>
                  <Text style={{ color: '#777276', fontSize: 9, marginTop: 1 }} numberOfLines={1}>
                    {shop ? locality(shop.address) : 'Verified chair'}
                  </Text>
                </View>

                {/* floating mini cards */}
                <View
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 66,
                    width: 46,
                    height: 46,
                    borderRadius: 12,
                    backgroundColor: '#FFFFFF',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [{ rotate: '-14deg' }],
                    elevation: 5,
                    shadowColor: '#000',
                    shadowOpacity: 0.14,
                    shadowRadius: 8,
                    shadowOffset: { width: 0, height: 4 },
                  }}
                >
                  <MaterialCommunityIcons name="content-cut" size={22} color={colors.accent} />
                </View>
                <View
                  style={{
                    position: 'absolute',
                    left: 32,
                    top: 90,
                    width: 34,
                    height: 44,
                    borderRadius: 8,
                    backgroundColor: '#8A0B2E',
                    alignItems: 'center',
                    justifyContent: 'center',
                    elevation: 5,
                  }}
                >
                  <MaterialCommunityIcons name="brush" size={16} color="#FFFFFF" />
                </View>
                <View
                  style={{
                    position: 'absolute',
                    left: 56,
                    top: 98,
                    width: 34,
                    height: 40,
                    borderRadius: 8,
                    backgroundColor: '#0E9F8E',
                    alignItems: 'center',
                    justifyContent: 'center',
                    elevation: 6,
                  }}
                >
                  <MaterialCommunityIcons name="flower-tulip-outline" size={16} color="#FFFFFF" />
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* dots */}
      {ads.length > 1 ? (
        <View className="flex-row items-center justify-center" style={{ marginTop: 2, paddingBottom: 12 }}>
          {ads.map((ad, i) => (
            <Pressable
              key={ad.id}
              hitSlop={8}
              onPress={() => {
                setIndex(i);
                scrollRef.current?.scrollTo({ x: i * width, animated: true });
              }}
              style={{ marginHorizontal: 3 }}
            >
              <View
                style={{
                  width: i === index ? 20 : 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: i === index ? colors.accent : colors.maroon,
                  opacity: i === index ? 1 : 0.25,
                }}
              />
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={{ height: 12 }} />
      )}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Compact shop card (Verified shops / Previously booked)              */
/* ------------------------------------------------------------------ */

function MiniShopCard({
  shop,
  width,
  colors,
  fav,
  onFav,
  onBook,
}: {
  shop: Shop;
  width: number;
  colors: Colors;
  fav: boolean;
  onFav: () => void;
  onBook: () => void;
}) {
  return (
    <View
      style={{
        width,
        backgroundColor: colors.card,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 10,
        elevation: 2,
        shadowColor: '#000',
        shadowOpacity: 0.05,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
      }}
    >
      <Pressable onPress={onBook} className="active:opacity-95">
        <View className="relative" style={{ height: 96, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.pink }}>
          <Photo uri={shop.image} colors={colors} />

          {/* Rating Badge floating on image top-left */}
          <View
            className="absolute flex-row items-center rounded-full px-2.5 py-0.5"
            style={{ top: 7, left: 7, backgroundColor: 'rgba(0,0,0,0.68)' }}
          >
            <Ionicons name="star" size={10} color="#F59E0B" />
            <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', marginLeft: 2.5 }}>
              {shop.reviews > 0 ? shop.rating.toFixed(1) : 'New'}
            </Text>
          </View>

          {/* Favorite Button floating on image top-right */}
          <Pressable
            onPress={onFav}
            hitSlop={8}
            style={{
              position: 'absolute',
              top: 7,
              right: 7,
              width: 26,
              height: 26,
              borderRadius: 13,
              backgroundColor: 'rgba(255,255,255,0.92)',
              alignItems: 'center',
              justifyContent: 'center',
              elevation: 2,
            }}
          >
            <Ionicons name={fav ? 'heart' : 'heart-outline'} size={14} color={fav ? colors.accent : '#52525B'} />
          </Pressable>
        </View>
      </Pressable>

      <View className="px-1 pt-2">
        <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800' }} numberOfLines={1}>
          {shop.name}
        </Text>
        <View className="flex-row items-center mt-1">
          <Feather name="map-pin" size={11} color={colors.muted} style={{ marginRight: 3 }} />
          <Text style={{ color: colors.muted, fontSize: 11, flex: 1 }} numberOfLines={1}>
            {locality(shop.address)}
          </Text>
        </View>

        <Pressable
          onPress={onBook}
          className="flex-row items-center justify-center active:opacity-95"
          style={{ backgroundColor: colors.accent, borderRadius: 12, height: 34, marginTop: 10 }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.5 }}>BOOK</Text>
          <Feather name="arrow-right" size={12} color="#FFFFFF" style={{ marginLeft: 4 }} />
        </Pressable>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Full shop card (search results and the "Top rated" list)            */
/* ------------------------------------------------------------------ */

function ShopCard({
  shop,
  colors,
  isDarkMode,
  cardShadow,
  onOpen,
  onBook,
}: {
  shop: Shop;
  colors: Colors;
  isDarkMode: boolean;
  cardShadow: object;
  onOpen: () => void;
  onBook: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const tone =
    shop.type === 'UNISEX'
      ? { bg: isDarkMode ? '#052E22' : '#D1FAE5', fg: isDarkMode ? '#6EE7B7' : '#047857' }
      : shop.type === 'WOMEN'
        ? { bg: isDarkMode ? '#3B1230' : '#FCE7F3', fg: isDarkMode ? '#F9A8D4' : '#BE185D' }
        : { bg: colors.pink, fg: colors.accent };

  const longDescription = !!shop.description && shop.description.length > DESCRIPTION_PREVIEW_CHARS;
  const shownAmenities = shop.amenities.slice(0, 3);
  const extraAmenities = shop.amenities.length - shownAmenities.length;

  return (
    <Pressable
      onPress={onOpen}
      className="rounded-[26px] p-3 mb-4 active:opacity-95"
      style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, ...cardShadow }}
    >
      <View className="rounded-[18px] overflow-hidden" style={{ height: 160 }}>
        <Photo uri={shop.image} colors={colors} />

        <View className="absolute top-3 left-3 rounded-full px-2.5 py-1" style={{ backgroundColor: tone.bg }}>
          <Text className="font-extrabold text-[9px] tracking-wider" style={{ color: tone.fg }}>
            {shop.type}
          </Text>
        </View>

        <View
          className="absolute top-3 right-3 flex-row items-center rounded-full px-3 py-1.5"
          style={{ backgroundColor: isDarkMode ? 'rgba(24,24,27,0.92)' : 'rgba(255,255,255,0.95)' }}
        >
          <Ionicons name="star" size={13} color="#F59E0B" />
          <Text className="font-extrabold text-[12px] ml-1" style={{ color: colors.text }}>
            {shop.reviews > 0 ? shop.rating.toFixed(1) : 'New'}
          </Text>
          {shop.reviews > 0 ? (
            <Text className="text-[10px] ml-1" style={{ color: colors.muted }}>
              ({shop.reviews})
            </Text>
          ) : null}
        </View>
      </View>

      <View className="px-2 pt-3.5 pb-1">
        <View className="flex-row items-center justify-between mb-1.5">
          <Text className="flex-1 mr-3 font-extrabold text-[17px]" style={{ color: colors.text }} numberOfLines={1}>
            {shop.name}
          </Text>
          {shop.minPrice != null ? (
            <Text className="font-extrabold text-[15px]" style={{ color: colors.accent }}>
              From {CURRENCY}
              {shop.minPrice}
            </Text>
          ) : null}
        </View>

        <View className="flex-row items-center mb-2.5">
          <Feather name="map-pin" size={12} color={colors.muted} />
          <Text className="flex-1 text-[12px] ml-1.5" style={{ color: colors.muted }} numberOfLines={1}>
            {shop.address}
          </Text>
          {shop.distanceKm != null ? (
            <Text className="text-[12px] font-semibold ml-2" style={{ color: colors.muted }}>
              • {formatDistance(shop.distanceKm)}
            </Text>
          ) : null}
        </View>

        {shop.description ? (
          <View className="mb-3">
            <Text
              className="text-[13px] leading-[19px]"
              style={{ color: colors.muted }}
              numberOfLines={expanded ? undefined : 2}
            >
              {shop.description}
            </Text>
            {longDescription ? (
              <Pressable onPress={() => setExpanded((v) => !v)} hitSlop={8} className="self-start mt-1">
                <Text className="font-bold text-[12px]" style={{ color: colors.accent }}>
                  {expanded ? 'Show less' : 'Read more'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {shownAmenities.length > 0 ? (
          <View className="flex-row flex-wrap gap-1.5 mb-3">
            {shownAmenities.map((a) => (
              <View key={a} className="flex-row items-center rounded-full px-2.5 py-1" style={{ backgroundColor: colors.soft }}>
                <Feather name="check" size={10} color={colors.accent} />
                <Text className="text-[11px] font-semibold ml-1" style={{ color: colors.muted }}>
                  {a}
                </Text>
              </View>
            ))}
            {extraAmenities > 0 ? (
              <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: colors.soft }}>
                <Text className="text-[11px] font-semibold" style={{ color: colors.muted }}>
                  +{extraAmenities}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View className="flex-row items-center justify-between pt-3" style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
          {shop.status ? (
            <View
              className="flex-row items-center rounded-full px-3 py-1.5 flex-shrink"
              style={{
                backgroundColor: shop.status.open ? (isDarkMode ? '#052E22' : '#ECFDF5') : colors.soft,
              }}
            >
              <View
                className="h-2 w-2 rounded-full mr-2"
                style={{ backgroundColor: shop.status.open ? '#10B981' : colors.muted }}
              />
              <Text
                className="font-semibold text-[12px]"
                style={{
                  color: shop.status.open ? (isDarkMode ? '#6EE7B7' : '#047857') : colors.muted,
                }}
                numberOfLines={1}
              >
                {shop.status.label}
              </Text>
            </View>
          ) : (
            <View />
          )}

          <View className="flex-row items-center gap-2 ml-2">
            {shop.phone ? (
              <Pressable
                onPress={() => callShop(shop.phone!)}
                className="h-10 w-10 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
                hitSlop={4}
              >
                <Feather name="phone" size={16} color={colors.text} />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => openDirections(shop)}
              className="h-10 w-10 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.soft }}
              hitSlop={4}
            >
              <Feather name="navigation" size={16} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={onBook}
          className="flex-row items-center justify-center rounded-full py-3.5 mt-3 active:opacity-90"
          style={{ backgroundColor: colors.accent }}
        >
          <Text className="text-white font-extrabold text-[14px] mr-2">Book Now</Text>
          <Feather name="arrow-right" size={16} color="#FFFFFF" />
        </Pressable>
      </View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function ExploreScreen() {
  const { isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();

  const c: Colors = {
    pageBg: isDarkMode ? '#09090B' : '#FFFFFF',
    background: isDarkMode ? '#09090B' : '#FFFFFF',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F6F2F2',
    tint: isDarkMode ? '#1D1517' : '#FBF6F5',
    text: isDarkMode ? '#FAFAFA' : '#1B1C1C',
    muted: isDarkMode ? '#A1A1AA' : '#6F696B',
    placeholder: isDarkMode ? '#71717A' : '#6F696B',
    border: isDarkMode ? '#27272A' : '#EFE7E7',
    pink: isDarkMode ? '#3A1522' : '#FDECEF',
    dark: isDarkMode ? '#FAFAFA' : '#18181B',
    onDark: isDarkMode ? '#18181B' : '#FFFFFF',
    accent: '#BA0036',
    maroon: isDarkMode ? '#FFD9DE' : '#4A0A1D',
    glass: isDarkMode ? 'rgba(39,39,42,0.82)' : 'rgba(255,255,255,0.78)',
  };

  const cardShadow = {
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  } as const;

  const params = useLocalSearchParams<{ q?: string; filters?: string }>();

  /* ---- state ---- */
  const [searchQuery, setSearchQuery] = useState('');
  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
  const [selectedSort, setSelectedSort] = useState<SortBy>('rating');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<TypeFilter>('ALL');
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [chairsOnly, setChairsOnly] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [quickGender, setQuickGender] = useState<'ALL' | 'MEN' | 'WOMEN'>('ALL');

  // the category-aware gradient that runs from the top of the screen down to the ad
  const gradStops: Stop[] = useMemo(() => {
    const cat = selectedCategory.toLowerCase();
    if (cat.includes('hair') || cat.includes('cut')) {
      return isDarkMode
        ? [[0, '#0D2E1B'], [0.5, '#144027'], [1, '#1E5D3C']]
        : [[0, '#E6F4EA'], [0.5, '#C6E7D0'], [1, '#98D8A7']];
    }
    if (cat.includes('beard') || cat.includes('shave') || cat.includes('trim')) {
      return isDarkMode
        ? [[0, '#2A1A08'], [0.5, '#452B0D'], [1, '#6A4211']]
        : [[0, '#FEF3C7'], [0.5, '#FDE68A'], [1, '#FCD34D']];
    }
    if (cat.includes('nail')) {
      return isDarkMode
        ? [[0, '#2A0A22'], [0.5, '#4A123C'], [1, '#6A1C52']]
        : [[0, '#FCE7F3'], [0.5, '#FBCFE8'], [1, '#F472B6']];
    }
    if (cat.includes('facial') || cat.includes('face') || cat.includes('skin')) {
      return isDarkMode
        ? [[0, '#1E1B4B'], [0.5, '#312E81'], [1, '#4338CA']]
        : [[0, '#EEF2FF'], [0.5, '#E0E7FF'], [1, '#C7D2FE']];
    }
    if (cat.includes('massage') || cat.includes('spa')) {
      return isDarkMode
        ? [[0, '#0A1C2A'], [0.5, '#12324A'], [1, '#1C4E72']]
        : [[0, '#E0F2FE'], [0.5, '#BAE6FD'], [1, '#7DD3FC']];
    }
    return isDarkMode
      ? [
          [0, '#1B0A10'],
          [0.5, '#3A0F1E'],
          [1, '#6A112B'],
        ]
      : [
          [0, '#FFE6EB'],
          [0.5, '#FCC4D1'],
          [1, '#F27D97'],
        ];
  }, [isDarkMode, selectedCategory]);
  const gradTop = gradStops[0][1];
  const gradBottom = gradStops[gradStops.length - 1][1];

  const [shopsList, setShopsList] = useState<Shop[]>([]);
  const [ads, setAds] = useState<Ad[]>([]);
  const [allServices, setAllServices] = useState<QuickService[]>([]);
  const [chairs, setChairs] = useState<Record<string, number>>({});
  const [past, setPast] = useState<PastShop[]>([]);
  const [favs, setFavs] = useState<Set<string>>(new Set());
  const [userId, setUserId] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState('Set your location');
  const [locating, setLocating] = useState(false);

  const seenAds = useRef<Set<string>>(new Set());

  /* ---- sticky search + categories ---- */
  const scrollY = useRef(new Animated.Value(0)).current;
  const [headerH, setHeaderH] = useState(0); // scrolling header (brand, headline, location)
  const [barH, setBarH] = useState(0); // search + category tabs
  const [isPinned, setIsPinned] = useState(false);
  const pinY = insets.top + 4;
  const travel = Math.max(headerH - pinY, 1);

  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      const next = value >= travel - 2;
      setIsPinned((prev) => (prev === next ? prev : next));
    });
    return () => scrollY.removeListener(id);
  }, [scrollY, travel]);

  const barTranslate = scrollY.interpolate({
    inputRange: [0, travel],
    outputRange: [0, -travel],
    extrapolateRight: 'clamp',
  });
  const barBgOpacity = scrollY.interpolate({
    inputRange: [Math.max(travel - 28, 0), travel],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  /* ---- cart for Quick Services ---- */
  const [cart, setCart] = useState<QuickService[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  /* ---- animated search placeholder ---- */
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const PLACEHOLDER_COUNT = 4;

  useEffect(() => {
    const interval = setInterval(() => {
      Animated.sequence([
        Animated.timing(slideAnim, { toValue: -14, duration: 220, useNativeDriver: true }),
        Animated.timing(slideAnim, { toValue: 14, duration: 0, useNativeDriver: true }),
      ]).start(() => {
        setPlaceholderIndex((prev) => (prev + 1) % PLACEHOLDER_COUNT);
        Animated.timing(slideAnim, { toValue: 0, duration: 220, useNativeDriver: true }).start();
      });
    }, 4000);
    return () => clearInterval(interval);
  }, [slideAnim]);

  useEffect(() => {
    if (params.q) setSearchQuery(params.q);
    if (params.filters === '1') setIsFilterModalVisible(true);
  }, [params.q, params.filters]);

  useEffect(() => {
    if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);

  const handleSelectCategory = (cat: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSelectedCategory(cat);
  };

  /* ---- device location ---- */
  const detectLocation = useCallback(async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setLocationLabel('Location is off');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      const [a] = await Location.reverseGeocodeAsync(pos.coords);
      const label = [a?.district ?? a?.name, a?.city ?? a?.subregion].filter(Boolean).join(', ');
      setLocationLabel(label || 'Current location');
    } catch {
      setLocationLabel('Location unavailable');
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    detectLocation();
  }, [detectLocation]);

  /* ---- ads ---- */
  const DEFAULT_ADS: Ad[] = useMemo(
    () => [
      {
        id: 'default-ad-vip-1',
        title: 'Zero Wait VIP Salon Chair',
        subtitle: 'Skip the waiting line. Your chair is held for your slot.',
        discount_label: 'VIP Chair',
        badge_text: 'ZERO WAIT',
        cta_label: 'Book Chair',
        image_url: null,
        shop_id: null,
        target_url: null,
      },
      {
        id: 'default-ad-1',
        title: 'Precision Hair Styling & Gel Nails',
        subtitle: 'Get a fresh look with top-rated master stylists today.',
        discount_label: '20% OFF',
        badge_text: 'LIMITED OFFER',
        cta_label: 'Book Chair',
        image_url: 'https://images.unsplash.com/photo-1560066984-138dadb4c035?q=80&w=800&auto=format&fit=crop',
        shop_id: null,
        target_url: null,
      },
      {
        id: 'default-ad-2',
        title: 'Luxury Facial & Spa Treatment',
        subtitle: 'Relax and rejuvenate with premium skincare sessions.',
        discount_label: '₹300 OFF',
        badge_text: 'SPECIAL DEAL',
        cta_label: 'Explore Salon',
        image_url: 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?q=80&w=800&auto=format&fit=crop',
        shop_id: null,
        target_url: null,
      },
    ],
    []
  );

  const loadAds = useCallback(async () => {
    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from('ads')
        .select('*')
        .eq('is_active', true)
        .lte('starts_at', nowIso)
        .or(`ends_at.is.null,ends_at.gte.${nowIso}`)
        .order('sort_order', { ascending: true })
        .limit(3);
      if (error || !data || data.length === 0) setAds(DEFAULT_ADS);
      else setAds(data as Ad[]);
    } catch {
      setAds(DEFAULT_ADS);
    }
  }, [DEFAULT_ADS]);

  const getCategoryAds = useCallback(
    (cat: string): Ad[] => {
      const k = cat.toLowerCase();
      const make = (
        id: string,
        title: string,
        subtitle: string,
        discount: string,
        badge: string,
        cta: string,
        image: string
      ): Ad[] => [
        { id, title, subtitle, discount_label: discount, badge_text: badge, cta_label: cta, image_url: image, shop_id: null, target_url: null },
      ];
      if (k.includes('hair') || k.includes('cut'))
        return make('cat-ad-hair', 'Precision Haircuts & Fades', 'Expert styling tailored to your look by master barbers.', '25% OFF', 'HAIR SPECIAL', 'Book Haircut', 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=800&auto=format&fit=crop');
      if (k.includes('beard') || k.includes('shave'))
        return make('cat-ad-beard', 'Hot Towel Shave & Beard Sculpting', 'Crisp line-ups and soothing steam towel treatments.', '₹150 OFF', 'BEARD CARE', 'Book Beard Trim', 'https://images.unsplash.com/photo-1621605815971-fbc98d665033?q=80&w=800&auto=format&fit=crop');
      if (k.includes('nail'))
        return make('cat-ad-nails', 'Gel Nails & Luxury Manicure', 'Nail art, manicures and pedicures by top technicians.', '30% OFF', 'NAIL STUDIO', 'Book Nails', 'https://images.unsplash.com/photo-1632345031435-8727f6897d53?q=80&w=800&auto=format&fit=crop');
      if (k.includes('massage') || k.includes('spa'))
        return make('cat-ad-massage', 'Relaxing Head & Shoulder Massage', 'Unwind with professional therapeutic spa sessions.', '₹400 OFF', 'SPA & MASSAGE', 'Book Massage', 'https://images.unsplash.com/photo-1540555700478-4be289fbecef?q=80&w=800&auto=format&fit=crop');
      return ads;
    },
    [ads]
  );

  const currentAds = useMemo(
    () => (selectedCategory === 'All' ? ads : getCategoryAds(selectedCategory)),
    [selectedCategory, ads, getCategoryAds]
  );

  /* ---- shops + services ---- */
  const loadShops = useCallback(async () => {
    setLoadError(null);
    try {
      const { data, error } = await shopService.getShops();
      if (error) throw new Error(typeof error === 'string' ? error : (error as any).message);
      const rows: any[] = data ?? [];

      const minPrice: Record<string, number> = {};
      const svcs: QuickService[] = [];
      if (rows.length > 0) {
        const { data: services } = await supabase
          .from('shop_services')
          .select('*')
          .in('shop_id', rows.map((r) => String(r.id)));
        (services ?? []).forEach((sv: any) => {
          const p = Number(sv.price);
          if (isNaN(p)) return;
          const sid = String(sv.shop_id);
          if (minPrice[sid] === undefined || p < minPrice[sid]) minPrice[sid] = p;
          svcs.push({
            id: String(sv.id),
            shopId: sid,
            name: String(sv.name ?? 'Service'),
            price: p,
            duration: Number(sv.duration_minutes) || 30,
            category: String(sv.category ?? ''),
            createdAt: sv.created_at ? new Date(sv.created_at).getTime() : 0,
          });
        });
      }
      setAllServices(svcs);

      const mapped: Shop[] = await Promise.all(
        rows.map(async (s) => {
          const { data: revs } = await reviewService.getReviews(String(s.id));
          const list = Array.isArray(revs) ? revs : [];
          const avg =
            list.length > 0
              ? list.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / list.length
              : 0;
          return {
            id: String(s.id),
            name: s.name,
            type: normalizeType(s.type ?? s.shop_type),
            description: s.description?.trim() || null,
            rating: Math.round(avg * 10) / 10,
            reviews: list.length,
            address: s.address ?? '',
            phone: s.phone ?? null,
            latitude: s.latitude ?? null,
            longitude: s.longitude ?? null,
            amenities: Array.isArray(s.amenities) ? s.amenities : [],
            image: s.image_url ?? s.cover_image_url ?? s.image_urls?.[0] ?? null,
            distanceKm:
              s.latitude != null && s.longitude != null && coords
                ? haversineKm(coords.lat, coords.lng, s.latitude, s.longitude)
                : null,
            minPrice: minPrice[String(s.id)] ?? null,
            status: getOpenStatus(s),
          };
        })
      );
      setShopsList(mapped);
    } catch (e: any) {
      if (__DEV__) console.log('Explore load failed:', e);
      setLoadError(e?.message ?? 'Could not load shops.');
    }
  }, [coords]);

  /* ---- free chairs right now ---- */
  const loadChairs = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('shop_chairs_now');
      if (error) {
        setChairs({});
        return;
      }
      const map: Record<string, number> = {};
      (data ?? []).forEach((r: any) => {
        map[String(r.shop_id)] = Number(r.free_chairs) || 0;
      });
      setChairs(map);
    } catch {
      setChairs({});
    }
  }, []);

  /* ---- per-user data: past bookings, favourites, unread, avatar ---- */
  const loadUserData = useCallback(async () => {
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth?.user?.id ?? null;
      setUserId(uid);
      if (!uid) {
        setPast([]);
        setFavs(new Set());
        setUnread(0);
        return;
      }

      const [bk, fv, nt, pf] = await Promise.all([
        supabase
          .from('bookings')
          .select('shop_id,date')
          .eq('customer_id', uid)
          .order('date', { ascending: false })
          .limit(30),
        supabase.from('favorites').select('shop_id').eq('user_id', uid),
        supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', uid)
          .is('read_at', null),
        supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
      ]);

      const seen = new Set<string>();
      const list: PastShop[] = [];
      (bk.data ?? []).forEach((b: any) => {
        const id = String(b.shop_id);
        if (!seen.has(id)) {
          seen.add(id);
          list.push({ shopId: id, lastDate: String(b.date ?? '') });
        }
      });
      setPast(list);
      setFavs(new Set((fv.data ?? []).map((f: any) => String(f.shop_id))));
      setUnread(nt.count ?? 0);
      const av = (pf.data as any)?.avatar_url ?? (pf.data as any)?.photo_url ?? null;
      setAvatarUrl(typeof av === 'string' && av.startsWith('http') ? av : null);
    } catch (e) {
      if (__DEV__) console.log('Explore user data note:', e);
    }
  }, []);

  useEffect(() => {
    (async () => {
      setIsLoading(true);
      await Promise.all([loadShops(), loadAds(), loadChairs(), loadUserData()]);
      setIsLoading(false);
    })();
  }, [loadShops, loadAds, loadChairs, loadUserData]);

  useEffect(() => {
    const t = setInterval(loadChairs, 30000);
    return () => clearInterval(t);
  }, [loadChairs]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([loadShops(), loadAds(), loadChairs(), loadUserData()]);
    setIsRefreshing(false);
  };

  const toggleFav = async (shopId: string) => {
    if (!userId) {
      router.push('/login' as any);
      return;
    }
    const on = favs.has(shopId);
    setFavs((prev) => {
      const next = new Set(prev);
      if (on) next.delete(shopId);
      else next.add(shopId);
      return next;
    });
    const { error } = on
      ? await supabase.from('favorites').delete().eq('user_id', userId).eq('shop_id', shopId)
      : await supabase.from('favorites').insert({ user_id: userId, shop_id: shopId });
    if (error) loadUserData();
  };

  /* ---- derived ---- */
  const shopById = useMemo(() => {
    const m: Record<string, Shop> = {};
    shopsList.forEach((s) => (m[s.id] = s));
    return m;
  }, [shopsList]);

  const categories = useMemo(() => {
    const seen = new Set<string>(['All', 'Hair Cut', 'Beard', 'Facial', 'Massage', 'Nails']);
    allServices.forEach((s) => {
      const cat = s.category?.trim();
      if (cat && cat.toLowerCase() !== 'general') seen.add(cat);
    });
    return Array.from(seen);
  }, [allServices]);

  // a category gets a NEW badge when a service in it was added recently
  const newCategories = useMemo(() => {
    const cutoff = Date.now() - NEW_CATEGORY_DAYS * 86400000;
    const out = new Set<string>();
    categories.forEach((cat) => {
      if (cat === 'All') return;
      if (allServices.some((s) => s.createdAt > cutoff && serviceMatchesCategory(s, cat))) out.add(cat);
    });
    return out;
  }, [categories, allServices]);

  const shopIdsForCategory = useMemo(() => {
    if (selectedCategory === 'All') return null;
    return new Set(allServices.filter((s) => serviceMatchesCategory(s, selectedCategory)).map((s) => s.shopId));
  }, [allServices, selectedCategory]);

  const serviceMatchShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(allServices.filter((s) => s.name.toLowerCase().includes(q)).map((s) => s.shopId));
  }, [allServices, searchQuery]);

  const filteredShops = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shopsList
      .filter((shop) => {
        const matchesSearch =
          !q ||
          shop.name.toLowerCase().includes(q) ||
          shop.address.toLowerCase().includes(q) ||
          shop.type.toLowerCase().includes(q) ||
          (shop.description ?? '').toLowerCase().includes(q) ||
          serviceMatchShops.has(shop.id);
        const matchesType = selectedTypeFilter === 'ALL' || shop.type === selectedTypeFilter;
        const matchesOpen = !openNowOnly || shop.status?.open === true;
        const matchesCat = !shopIdsForCategory || shopIdsForCategory.has(shop.id);
        const matchesChairs = !chairsOnly || (chairs[shop.id] ?? 0) > 0;
        return matchesSearch && matchesType && matchesOpen && matchesCat && matchesChairs;
      })
      .sort((a, b) => {
        if (selectedSort === 'distance') {
          if (a.distanceKm == null && b.distanceKm == null) return 0;
          if (a.distanceKm == null) return 1;
          if (b.distanceKm == null) return -1;
          return a.distanceKm - b.distanceKm;
        }
        return b.rating - a.rating;
      });
  }, [shopsList, searchQuery, selectedTypeFilter, openNowOnly, selectedSort, shopIdsForCategory, chairsOnly, chairs, serviceMatchShops]);

  const freeNowShops = useMemo(
    () =>
      shopsList
        .filter((s) => (chairs[s.id] ?? 0) > 0 && s.status?.open !== false)
        .sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9) || b.rating - a.rating),
    [shopsList, chairs]
  );
  const totalFreeChairs = freeNowShops.reduce((n, s) => n + (chairs[s.id] ?? 0), 0);

  const pastShops = useMemo(
    () => past.map((p) => shopById[p.shopId]).filter(Boolean).slice(0, 8) as Shop[],
    [past, shopById]
  );

  // "Verified shops" row: category-aware, best rated first
  const verifiedShops = useMemo(() => {
    const pool = shopIdsForCategory ? shopsList.filter((s) => shopIdsForCategory.has(s.id)) : shopsList;
    return [...pool].sort((a, b) => b.rating - a.rating || b.reviews - a.reviews).slice(0, 8);
  }, [shopsList, shopIdsForCategory]);

  const quickServices = useMemo(
    () =>
      allServices
        .filter((s) => s.price <= 199 && s.duration <= 20)
        .filter((s) => {
          if (quickGender === 'ALL') return true;
          const t = shopById[s.shopId]?.type;
          return !t || t === 'UNISEX' || t === quickGender;
        })
        .filter((s) => selectedCategory === 'All' || serviceMatchesCategory(s, selectedCategory))
        .sort((a, b) => a.price - b.price)
        .slice(0, 8),
    [allServices, shopById, quickGender, selectedCategory]
  );

  const filtersActive = selectedTypeFilter !== 'ALL' || openNowOnly || chairsOnly || selectedCategory !== 'All';
  const clearFilters = () => {
    setSelectedTypeFilter('ALL');
    setOpenNowOnly(false);
    setChairsOnly(false);
    setSelectedCategory('All');
  };

  // search suggestions typed in the bar
  const placeholders = useMemo(() => {
    const cats = categories.filter((x) => x !== 'All').slice(0, 3).map((x) => x.toLowerCase());
    const first = shopsList[0]?.name?.split(' ')[0];
    const hint = [...cats, ...(first ? [first] : [])].join(', ');
    return [
      hint ? `Search "${hint}…"` : 'Search salons, stylists, services...',
      'Find hair styling, gel nails & facials...',
      'Discover top-rated salons near you...',
      'Book your styling session in seconds...',
    ];
  }, [categories, shopsList]);

  /* ---- navigation + ad actions ---- */
  const handleBookPress = (shopId: string, shopName: string, serviceId?: string) => {
    router.push({ pathname: '/slot', params: serviceId ? { shopId, shopName, serviceId } : { shopId, shopName } });
  };

  const shopFor = (shopId: string | null) => (shopId ? (shopById[String(shopId)] ?? null) : null);

  const cartShop = cart.length > 0 ? shopFor(cart[0].shopId) : null;
  const cartTotal = cart.reduce((n, x) => n + x.price, 0);
  const cartMins = cart.reduce((n, x) => n + x.duration, 0);

  const toggleCart = (sv: QuickService) => {
    if (cart.some((x) => x.id === sv.id)) {
      setCart((prev) => prev.filter((x) => x.id !== sv.id));
      return;
    }
    // one booking = one shop, so adding from another shop starts a new cart
    if (cart.length > 0 && cart[0].shopId !== sv.shopId) {
      Alert.alert(
        'Start a new booking?',
        `Your cart has services from ${cartShop?.name ?? 'another shop'}. Adding this will replace them.`,
        [
          { text: 'Keep current', style: 'cancel' },
          { text: 'Replace', onPress: () => setCart([sv]) },
        ]
      );
      return;
    }
    setCart((prev) => [...prev, sv]);
  };

  const goToChair = () => {
    if (!cartShop) return;
    setCartOpen(false);
    router.push({
      pathname: '/slot',
      params: {
        shopId: cartShop.id,
        shopName: cartShop.name,
        serviceId: cart[0].id,
        serviceIds: cart.map((x) => x.id).join(','),
      },
    });
  };

  const handleAdPress = (ad: Ad) => {
    supabase.rpc('track_ad_click', { p_ad_id: ad.id }).then(() => {});
    if (ad.shop_id) handleBookPress(String(ad.shop_id), shopFor(ad.shop_id)?.name ?? ad.title);
    else if (ad.target_url) Linking.openURL(ad.target_url).catch(() => {});
  };

  const handleAdSeen = (ad: Ad) => {
    if (seenAds.current.has(ad.id)) return;
    seenAds.current.add(ad.id);
    supabase.rpc('track_ad_impression', { p_ad_id: ad.id }).then(() => {});
  };

  const showSections = searchQuery.length === 0 && !filtersActive;
  const pastCount = Math.min(Math.max(pastShops.length, 1), 3);
  const pastWidth = Math.floor((screenWidth - 32 - (pastCount - 1) * 10) / pastCount);

  const verifiedCount = Math.min(Math.max(verifiedShops.length, 1), 3);
  const verifiedWidth = Math.floor((screenWidth - 32 - (verifiedCount - 1) * 10) / verifiedCount);

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const circleBtn = {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: c.glass,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.pageBg }}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      {/* fills the area behind the top bounce so no white gap shows */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 320, backgroundColor: gradTop }} />

      <Animated.ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: cart.length > 0 ? 190 : 120 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={c.accent}
            colors={[c.accent]}
            progressViewOffset={insets.top}
          />
        }
      >
        {/* ================= GRADIENT BLOCK: header, search, tabs, ad ================= */}
        <View style={{ position: 'relative' }}>
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: isDarkMode ? '#18181B' : '#FFFFFF',
              borderBottomWidth: 1,
              borderBottomColor: c.border,
            }}
          />

          <View
            onLayout={(e) => setHeaderH(e.nativeEvent.layout.height)}
            style={{ paddingTop: insets.top + 10, paddingBottom: 14 }}
          >
            {/* HEADER */}
            <View className="flex-row items-start justify-between" style={{ paddingHorizontal: 16 }}>
              <View className="flex-1 mr-3">
                <Text style={{ fontSize: 13, fontWeight: '700', color: c.accent }}>
                  BookMyStyle <Text style={{ color: c.text, fontWeight: '600' }}>in</Text>
                </Text>
                <Text
                  style={{ color: c.text, fontSize: 29, lineHeight: 35, fontWeight: '800', letterSpacing: -0.8, marginTop: 1 }}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {totalFreeChairs > 0
                    ? `${totalFreeChairs} chair${totalFreeChairs === 1 ? '' : 's'} free now`
                    : 'Find your barber'}
                </Text>
                <Pressable onPress={detectLocation} className="flex-row items-center" style={{ marginTop: 4 }} hitSlop={6}>
                  <Text style={{ color: c.accent, fontSize: 13, fontWeight: '800', marginRight: 4 }}>HERE</Text>
                  <Text style={{ color: c.muted, fontSize: 13, fontWeight: '500', flexShrink: 1 }} numberOfLines={1}>
                    - {locationLabel}
                  </Text>
                  {locating ? (
                    <ActivityIndicator size="small" color={c.accent} style={{ marginLeft: 6 }} />
                  ) : (
                    <Feather name="chevron-down" size={17} color={c.text} style={{ marginLeft: 6 }} />
                  )}
                </Pressable>
              </View>

              <View className="flex-row items-center" style={{ gap: 8 }}>
                <Pressable onPress={() => router.push('/notifications')} style={circleBtn}>
                  <Feather name="bell" size={19} color={c.text} />
                  {unread > 0 ? (
                    <View
                      style={{
                        position: 'absolute',
                        top: -2,
                        right: -2,
                        minWidth: 18,
                        height: 18,
                        borderRadius: 9,
                        backgroundColor: c.accent,
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingHorizontal: 4,
                        borderWidth: 2,
                        borderColor: gradTop,
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '800' }}>{unread > 9 ? '9+' : unread}</Text>
                    </View>
                  ) : null}
                </Pressable>
                <Pressable
                  onPress={() => router.push('/(tabs)/profile' as any)}
                  style={[circleBtn, { overflow: 'hidden' }]}
                >
                  {avatarUrl ? (
                    <Image source={{ uri: avatarUrl }} style={{ width: 44, height: 44 }} />
                  ) : (
                    <Ionicons name="person" size={20} color={c.text} />
                  )}
                </Pressable>
              </View>
            </View>
          </View>

          {/* search + tabs live in the sticky layer; this keeps their space */}
          <View style={{ height: barH }} />

          {/* AD HERO */}
            <View style={{ marginTop: 8 }}>
              {isLoading ? (
                <View style={{ height: AD_HEIGHT, paddingHorizontal: 20, paddingTop: 16 }}>
                  <View style={{ width: 120, height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.55)' }} />
                  <View style={{ width: '58%', height: 24, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.55)', marginTop: 14 }} />
                  <View style={{ width: '48%', height: 24, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.45)', marginTop: 8 }} />
                  <View style={{ width: 130, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.6)', marginTop: 24 }} />
                </View>
              ) : currentAds.length > 0 ? (
                <AdHero ads={currentAds} shopFor={shopFor} onPressAd={handleAdPress} onSeen={handleAdSeen} colors={c} />
              ) : (
                <View style={{ height: 16 }} />
              )}
            </View>
        </View>

        {/* zigzag edge between the gradient and the page */}
        <Zigzag color={gradBottom} background={c.pageBg} width={screenWidth} />

        {/* ================= PAGE CONTENT ================= */}
        <View style={{ backgroundColor: c.pageBg, paddingHorizontal: 16, paddingTop: 22 }}>
          {isLoading ? (
            <ExploreSkeletonLoader isDarkMode={isDarkMode} />
          ) : (
            <View>
              {/* PREVIOUSLY BOOKED */}
              {showSections && pastShops.length > 0 ? (
                <View style={{ marginBottom: 26 }}>
                  <SectionTitle title="Book again" subtitle="Shops you've visited before" colors={c} />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {pastShops.map((s) => (
                      <MiniShopCard
                        key={s.id}
                        shop={s}
                        width={pastWidth}
                        colors={c}
                        fav={favs.has(s.id)}
                        onFav={() => toggleFav(s.id)}
                        onBook={() => handleBookPress(s.id, s.name)}
                      />
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {/* VERIFIED SHOPS */}
              {showSections && verifiedShops.length > 0 ? (
                <View style={{ marginBottom: 26 }}>
                  <SectionTitle title="Verified shops" colors={c} />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                    {verifiedShops.map((s) => (
                      <MiniShopCard
                        key={s.id}
                        shop={s}
                        width={verifiedWidth}
                        colors={c}
                        fav={favs.has(s.id)}
                        onFav={() => toggleFav(s.id)}
                        onBook={() => handleBookPress(s.id, s.name)}
                      />
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {/* CHAIRS AVAILABLE NOW */}
              {showSections && freeNowShops.length > 0 ? (
                <View style={{ marginBottom: 26 }}>
                  <SectionTitle
                    title="Chairs Available Now"
                    subtitle="Walk in or instant book verified vacant chairs"
                    action="See all"
                    onAction={() => setChairsOnly(true)}
                    colors={c}
                  />
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                    {freeNowShops.slice(0, 8).map((s) => {
                      const n = chairs[s.id] ?? 0;
                      return (
                        <View
                          key={s.id}
                          style={{
                            width: 212,
                            backgroundColor: c.card,
                            borderRadius: 22,
                            borderWidth: 1,
                            borderColor: c.border,
                            padding: 12,
                          }}
                        >
                          <View className="flex-row items-start justify-between">
                            <View style={{ width: 38, height: 38, borderRadius: 10, overflow: 'hidden', backgroundColor: c.pink }}>
                              <Photo uri={s.image} colors={c} />
                            </View>
                            <Text style={{ color: c.muted, fontSize: 11, fontWeight: '700' }}>
                              {n} Chair{n === 1 ? '' : 's'} Free
                            </Text>
                          </View>
                          <Text style={{ color: c.text, fontSize: 16, fontWeight: '800', marginTop: 10 }} numberOfLines={1}>
                            {s.name}
                          </Text>
                          <Text style={{ color: c.muted, fontSize: 12, marginTop: 1 }} numberOfLines={1}>
                            {locality(s.address)}
                            {s.distanceKm != null ? ` • ${formatDistance(s.distanceKm)}` : ''}
                          </Text>
                          <Pressable
                            onPress={() => handleBookPress(s.id, s.name)}
                            className="items-center justify-center active:opacity-90"
                            style={{ backgroundColor: c.accent, borderRadius: 12, height: 40, marginTop: 12 }}
                          >
                            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>Instant Book</Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}

              {/* QUICK SERVICES */}
              {showSections && allServices.some((s) => s.price <= 199 && s.duration <= 20) ? (
                <View style={{ marginBottom: 26 }}>
                  <SectionTitle
                    title={`Quick Services (Under ${CURRENCY}199)`}
                    subtitle="Express touch-ups in under 20 mins"
                    colors={c}
                  />

                  <View className="flex-row" style={{ gap: 10, marginBottom: 12 }}>
                    {(['ALL', 'MEN', 'WOMEN'] as const).map((g) => {
                      const on = quickGender === g;
                      return (
                        <Pressable
                          key={g}
                          onPress={() => setQuickGender(g)}
                          className="flex-row items-center"
                          style={{
                            height: 40,
                            borderRadius: 20,
                            paddingHorizontal: 16,
                            backgroundColor: on ? c.accent : c.soft,
                            borderWidth: 1,
                            borderColor: on ? c.accent : c.border,
                          }}
                        >
                          <MaterialCommunityIcons
                            name={g === 'ALL' ? 'storefront-outline' : g === 'MEN' ? 'face-man-outline' : 'face-woman-outline'}
                            size={17}
                            color={on ? '#FFFFFF' : c.text}
                          />
                          <Text style={{ color: on ? '#FFFFFF' : c.text, fontSize: 14, fontWeight: '800', marginLeft: 7 }}>
                            {g === 'ALL' ? 'All' : g === 'MEN' ? 'Men' : 'Women'}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {quickServices.length === 0 ? (
                    <Text style={{ color: c.muted, fontSize: 12, paddingVertical: 14 }}>No quick services here yet.</Text>
                  ) : (
                    <View className="flex-row flex-wrap" style={{ gap: 10 }}>
                      {quickServices.map((sv) => {
                        const inCart = cart.some((x) => x.id === sv.id);
                        return (
                        <Pressable
                          key={sv.id}
                          onPress={() => toggleCart(sv)}
                          className="active:opacity-90"
                          style={{
                            width: (screenWidth - 32 - 10) / 2,
                            backgroundColor: c.tint,
                            borderRadius: 18,
                            borderWidth: inCart ? 1.5 : 1,
                            borderColor: inCart ? c.accent : c.border,
                            padding: 12,
                          }}
                        >
                          <View className="flex-row items-center">
                            <View
                              style={{
                                width: 34,
                                height: 34,
                                borderRadius: 10,
                                backgroundColor: c.card,
                                alignItems: 'center',
                                justifyContent: 'center',
                                marginRight: 10,
                              }}
                            >
                              <MaterialCommunityIcons name={catIcon(sv.category || sv.name)} size={18} color={c.accent} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: c.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 }}>
                                {sv.duration} MINS
                              </Text>
                              <Text style={{ color: c.text, fontSize: 14, fontWeight: '800' }} numberOfLines={1}>
                                {sv.name}
                              </Text>
                            </View>
                          </View>

                          <View style={{ height: 1, backgroundColor: c.border, marginVertical: 10 }} />

                          <View className="flex-row items-center justify-between">
                            <Text style={{ color: c.text, fontSize: 17, fontWeight: '900' }}>
                              {CURRENCY}
                              {sv.price}
                            </Text>
                            <View
                              className="flex-row items-center rounded-full px-4 py-1.5"
                              style={{ backgroundColor: c.accent }}
                            >
                              <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800', marginRight: 4 }}>BOOK</Text>
                              <Feather name="arrow-right" size={12} color="#FFFFFF" />
                            </View>
                          </View>
                        </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : null}

              {/* ALL SHOPS / SEARCH RESULTS */}
              <View className="flex-row items-center justify-between" style={{ marginBottom: 14 }}>
                <Text style={{ color: c.text, fontSize: 20, fontWeight: '800', letterSpacing: -0.4 }}>
                  {chairsOnly ? 'Chairs Free Now' : selectedSort === 'distance' ? 'Nearest Shops' : 'Top Rated Shops'}
                  <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>
                    {'  '}
                    {filteredShops.length}
                  </Text>
                </Text>
                {filtersActive ? (
                  <Pressable onPress={clearFilters} hitSlop={8}>
                    <Text style={{ color: c.accent, fontSize: 12, fontWeight: '700' }}>Clear filters</Text>
                  </Pressable>
                ) : null}
              </View>

              {loadError ? (
                <View style={{ backgroundColor: c.card, borderRadius: 18, padding: 20, alignItems: 'center', ...cardShadow }}>
                  <Text style={{ color: c.accent, fontSize: 15, fontWeight: '800', marginBottom: 4 }}>Could not load shops</Text>
                  <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center', marginBottom: 14 }}>{loadError}</Text>
                  <Pressable onPress={() => loadShops()} style={{ backgroundColor: c.accent, borderRadius: 20, paddingHorizontal: 20, paddingVertical: 8 }}>
                    <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Try Again</Text>
                  </Pressable>
                </View>
              ) : filteredShops.length === 0 ? (
                <View style={{ paddingVertical: 56, alignItems: 'center' }}>
                  <Feather name="search" size={32} color={c.muted} />
                  <Text style={{ color: c.text, fontSize: 15, fontWeight: '700', marginTop: 12 }}>No shops found</Text>
                  <Text style={{ color: c.muted, fontSize: 12, marginTop: 4, textAlign: 'center' }}>
                    Try searching for another area or clear your active filters.
                  </Text>
                </View>
              ) : (
                filteredShops.map((shop) => (
                  <ShopCard
                    key={shop.id}
                    shop={shop}
                    colors={c}
                    isDarkMode={isDarkMode}
                    cardShadow={cardShadow}
                    onOpen={() => handleBookPress(shop.id, shop.name)}
                    onBook={() => handleBookPress(shop.id, shop.name)}
                  />
                ))
              )}
            </View>
          )}
        </View>
      </Animated.ScrollView>

      {/* ================= STICKY BAR + CART ================= */}
      <Animated.View
        pointerEvents={headerH > 0 && barH > 0 ? 'box-none' : 'none'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: headerH,
          zIndex: 30,
          opacity: headerH > 0 && barH > 0 ? 1 : 0,
          transform: [{ translateY: barTranslate }],
        }}
      >
        {/* frosted backdrop, fades in once the bar is pinned */}
        <Animated.View
          pointerEvents="none"
          style={{ position: 'absolute', top: -pinY, left: 0, right: 0, bottom: 0, opacity: barBgOpacity, overflow: 'hidden' }}
        >

          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: isDarkMode ? '#09090B' : '#FFFFFF',
              borderBottomWidth: 1,
              borderBottomColor: c.border,
            }}
          />
        </Animated.View>

        <View onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (!isPinned && Math.abs(h - barH) > 1) setBarH(h); }}>
            {/* SEARCH */}
            <View style={{ paddingHorizontal: 16 }}>
              <View
                className="flex-row items-center"
                style={{
                  backgroundColor: c.card,
                  height: 50,
                  borderRadius: 25,
                  paddingHorizontal: 16,
                  borderWidth: 1,
                  borderColor: c.border,
                  elevation: 3,
                  shadowColor: '#000',
                  shadowOpacity: 0.08,
                  shadowRadius: 10,
                  shadowOffset: { width: 0, height: 3 },
                }}
              >
                <Feather name="search" size={19} color={c.text} />
                <View style={{ flex: 1, marginLeft: 12, height: 24, justifyContent: 'center', overflow: 'hidden' }}>
                  <TextInput
                    placeholder=""
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    style={{ color: c.text, fontSize: 14, fontWeight: '500', padding: 0, width: '100%', zIndex: 10 }}
                    autoCorrect={false}
                  />
                  {searchQuery.length === 0 ? (
                    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center' }}>
                      <Animated.Text
                        style={{
                          transform: [{ translateY: isPinned ? 0 : slideAnim }],
                          opacity: isPinned ? 1 : slideAnim.interpolate({ inputRange: [-14, 0, 14], outputRange: [0, 1, 0] }),
                          color: c.placeholder,
                          fontSize: 14,
                          fontWeight: '500',
                        }}
                        numberOfLines={1}
                      >
                        {isPinned ? 'Search shops, barbers, services' : placeholders[placeholderIndex % placeholders.length]}
                      </Animated.Text>
                    </View>
                  ) : null}
                </View>
                {searchQuery.length > 0 ? (
                  <Pressable onPress={() => setSearchQuery('')} hitSlop={10} style={{ marginRight: 12 }}>
                    <Feather name="x" size={17} color={c.muted} />
                  </Pressable>
                ) : null}
                <Pressable onPress={() => setIsFilterModalVisible(true)} hitSlop={8}>
                  <MaterialCommunityIcons name="tune-variant" size={20} color={filtersActive ? c.accent : c.muted} />
                </Pressable>
              </View>

            </View>

            {/* CATEGORY TABS */}
            {categories.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginTop: 12 }}
                contentContainerStyle={{
                  paddingHorizontal: 18,
                  minWidth: screenWidth,
                  justifyContent: 'space-between',
                  columnGap: 18,
                }}
              >
                {categories.map((cat) => {
                  const on = selectedCategory === cat;
                  const isNew = newCategories.has(cat);
                  return (
                    <Pressable key={cat} onPress={() => handleSelectCategory(cat)} className="items-center" style={{ paddingTop: 10, minWidth: 54 }}>
                      {isNew ? (
                        <View
                          style={{
                            position: 'absolute',
                            top: 0,
                            backgroundColor: c.accent,
                            borderRadius: 8,
                            paddingHorizontal: 6,
                            paddingVertical: 1,
                            zIndex: 2,
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 8, fontWeight: '800' }}>NEW</Text>
                        </View>
                      ) : null}
                      <MaterialCommunityIcons
                        name={cat === 'All' ? 'dots-grid' : catIcon(cat)}
                        size={24}
                        color={on ? c.text : c.muted}
                        style={{ marginTop: 4 }}
                      />
                      <Text
                        style={{
                          color: on ? c.text : c.muted,
                          fontSize: 13,
                          fontWeight: on ? '800' : '500',
                          marginTop: 6,
                          marginBottom: 6,
                        }}
                      >
                        {cat}
                      </Text>
                      <View
                        style={{
                          height: 3,
                          width: on ? 40 : 0,
                          borderRadius: 2,
                          backgroundColor: c.accent,
                        }}
                      />
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
        </View>

        {/* search suggestions float under the pill */}
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 56, paddingHorizontal: 16 }}>
              {/* SEARCH SUGGESTIONS */}
              {searchQuery.trim().length > 0 ? (
                <View style={{ backgroundColor: c.card, borderRadius: 18, padding: 8, marginTop: 8, ...cardShadow }}>
                  {filteredShops.length > 0 ? (
                    filteredShops.slice(0, 5).map((s) => (
                      <Pressable
                        key={s.id}
                        onPress={() => handleBookPress(s.id, s.name)}
                        className="flex-row items-center justify-between active:opacity-80"
                        style={{ backgroundColor: c.soft, borderRadius: 12, padding: 12, marginBottom: 4 }}
                      >
                        <View className="flex-row items-center flex-1 mr-2">
                          <MaterialCommunityIcons name="storefront-outline" size={18} color={c.accent} />
                          <View style={{ marginLeft: 10, flex: 1 }}>
                            <Text style={{ color: c.text, fontSize: 14, fontWeight: '800' }} numberOfLines={1}>
                              {s.name}
                            </Text>
                            <Text style={{ color: c.muted, fontSize: 11 }} numberOfLines={1}>
                              {s.address}
                            </Text>
                          </View>
                        </View>
                        <View className="flex-row items-center">
                          <Ionicons name="star" size={12} color="#F59E0B" />
                          <Text style={{ color: c.text, fontSize: 12, fontWeight: '700', marginLeft: 4 }}>
                            {s.reviews > 0 ? s.rating.toFixed(1) : 'New'}
                          </Text>
                        </View>
                      </Pressable>
                    ))
                  ) : (
                    <View style={{ padding: 12, alignItems: 'center' }}>
                      <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>
                        No shops matching "{searchQuery}"
                      </Text>
                    </View>
                  )}
                </View>
              ) : null}

        </View>
      </Animated.View>

      {/* VIEW CHAIR BAR (sits above the floating tab bar) */}
      {cart.length > 0 && cartShop ? (
        <View
          style={{
            position: 'absolute',
            left: 16,
            right: 16,
            bottom: insets.bottom + 92,
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: 40,
            backgroundColor: c.accent,
            padding: 8,
            elevation: 8,
            shadowColor: c.accent,
            shadowOpacity: 0.35,
            shadowRadius: 14,
            shadowOffset: { width: 0, height: 6 },
          }}
        >
          <Pressable onPress={() => setCartOpen(true)} className="flex-row items-center flex-1 active:opacity-90">
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
              <MaterialCommunityIcons name="seat-outline" size={22} color={c.accent} />
              <View
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 20,
                  height: 20,
                  borderRadius: 10,
                  paddingHorizontal: 4,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: c.text,
                  borderWidth: 2,
                  borderColor: c.accent,
                }}
              >
                <Text style={{ color: c.pageBg, fontSize: 10, fontWeight: '800' }}>{cart.length}</Text>
              </View>
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '900' }}>View chair</Text>
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '600' }} numberOfLines={1}>
                {cart.length} Service{cart.length === 1 ? '' : 's'} selected • {CURRENCY}
                {cartTotal} • {cartMins} mins
              </Text>
            </View>
          </Pressable>
          <Pressable
            onPress={goToChair}
            className="active:opacity-80"
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.2)' }}
          >
            <Feather name="chevron-right" size={20} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}

      {/* CART SHEET */}
      <Modal visible={cartOpen} transparent animationType="slide" onRequestClose={() => setCartOpen(false)}>
        <View className="flex-1 justify-end">
          <Pressable onPress={() => setCartOpen(false)} className="absolute inset-0 bg-black/50" />
          <View style={{ backgroundColor: c.card, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 24, paddingBottom: 32 }}>
            <View className="flex-row items-center justify-between" style={{ marginBottom: 4 }}>
              <Text style={{ color: c.text, fontSize: 19, fontWeight: '800' }}>Your services</Text>
              <Pressable
                onPress={() => setCartOpen(false)}
                style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}
              >
                <Feather name="x" size={18} color={c.text} />
              </Pressable>
            </View>
            <Text style={{ color: c.muted, fontSize: 12, marginBottom: 16 }} numberOfLines={1}>
              {cartShop?.name}
              {cartShop?.address ? ` • ${cartShop.address}` : ''}
            </Text>

            {cart.map((x) => (
              <View
                key={x.id}
                className="flex-row items-center"
                style={{ backgroundColor: c.soft, borderRadius: 16, padding: 12, marginBottom: 8 }}
              >
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                  <MaterialCommunityIcons name={catIcon(x.category || x.name)} size={20} color={c.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: c.text, fontSize: 14, fontWeight: '800' }} numberOfLines={1}>{x.name}</Text>
                  <Text style={{ color: c.muted, fontSize: 11 }}>{x.duration} mins</Text>
                </View>
                <Text style={{ color: c.text, fontSize: 15, fontWeight: '900', marginRight: 12 }}>
                  {CURRENCY}
                  {x.price}
                </Text>
                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    const next = cart.filter((y) => y.id !== x.id);
                    setCart(next);
                    if (next.length === 0) setCartOpen(false);
                  }}
                >
                  <Feather name="trash-2" size={17} color={c.accent} />
                </Pressable>
              </View>
            ))}

            <View className="flex-row items-center justify-between" style={{ marginTop: 8, marginBottom: 16, paddingHorizontal: 4 }}>
              <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700' }}>Total • {cartMins} mins</Text>
              <Text style={{ color: c.text, fontSize: 20, fontWeight: '900' }}>
                {CURRENCY}
                {cartTotal}
              </Text>
            </View>

            <Pressable
              onPress={goToChair}
              className="items-center active:opacity-90"
              style={{ backgroundColor: c.accent, borderRadius: 30, paddingVertical: 18 }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }}>Choose time slot</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ================= FILTER MODAL ================= */}
      <Modal
        visible={isFilterModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsFilterModalVisible(false)}
      >
        <View className="flex-1 justify-end">
          <Pressable onPress={() => setIsFilterModalVisible(false)} className="absolute inset-0 bg-black/50" />
          <View className="rounded-t-[32px] p-6 pb-8" style={{ backgroundColor: c.card }}>
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-extrabold text-[19px]" style={{ color: c.text }}>
                Filter & Sort Shops
              </Text>
              <Pressable
                onPress={() => setIsFilterModalVisible(false)}
                className="h-9 w-9 rounded-full items-center justify-center"
                style={{ backgroundColor: c.soft }}
              >
                <Feather name="x" size={18} color={c.text} />
              </Pressable>
            </View>

            <Text className="font-bold text-[13px] mb-3" style={{ color: c.muted }}>
              SHOP TYPE
            </Text>
            <View className="flex-row flex-wrap gap-2 mb-5">
              {TYPE_FILTERS.map((t) => {
                const on = selectedTypeFilter === t;
                return (
                  <Pressable
                    key={t}
                    onPress={() => setSelectedTypeFilter(t)}
                    className="flex-row items-center rounded-full px-4 py-2.5"
                    style={{ backgroundColor: on ? c.dark : c.soft }}
                  >
                    {on ? <Feather name="check" size={13} color={c.onDark} style={{ marginRight: 5 }} /> : null}
                    <Text className="font-bold text-[12px]" style={{ color: on ? c.onDark : c.muted }}>
                      {t === 'ALL' ? 'All' : t.charAt(0) + t.slice(1).toLowerCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text className="font-bold text-[13px] mb-3" style={{ color: c.muted }}>
              SORT BY
            </Text>
            <View className="flex-row gap-3 mb-2">
              {([{ id: 'rating', label: 'Highest Rating' }, { id: 'distance', label: 'Nearest Distance' }] as const).map((o) => {
                const on = selectedSort === o.id;
                const disabled = o.id === 'distance' && !coords;
                return (
                  <Pressable
                    key={o.id}
                    disabled={disabled}
                    onPress={() => setSelectedSort(o.id)}
                    className="flex-1 items-center rounded-2xl py-3.5"
                    style={{ backgroundColor: on ? c.dark : c.soft, opacity: disabled ? 0.45 : 1 }}
                  >
                    <Text className="font-bold text-[12px]" style={{ color: on ? c.onDark : c.muted }}>
                      {o.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {!coords ? (
              <Text className="text-[11px] mb-3" style={{ color: c.muted }}>
                Turn on location to sort by distance.
              </Text>
            ) : (
              <View className="mb-3" />
            )}

            <View className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 mb-3" style={{ backgroundColor: c.soft }}>
              <View>
                <Text className="font-bold text-[14px]" style={{ color: c.text }}>Open now</Text>
                <Text className="text-[12px]" style={{ color: c.muted }}>Only shops currently open</Text>
              </View>
              <Switch value={openNowOnly} onValueChange={setOpenNowOnly} trackColor={{ false: c.border, true: c.accent }} thumbColor="#FFFFFF" />
            </View>

            <View className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 mb-6" style={{ backgroundColor: c.soft }}>
              <View>
                <Text className="font-bold text-[14px]" style={{ color: c.text }}>Chairs free now</Text>
                <Text className="text-[12px]" style={{ color: c.muted }}>Only shops with a vacant chair</Text>
              </View>
              <Switch value={chairsOnly} onValueChange={setChairsOnly} trackColor={{ false: c.border, true: c.accent }} thumbColor="#FFFFFF" />
            </View>

            <Pressable
              onPress={() => setIsFilterModalVisible(false)}
              className="rounded-full py-[18px] items-center active:opacity-90"
              style={{ backgroundColor: c.accent }}
            >
              <Text className="text-white font-extrabold text-[15px]">Apply Filters</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}