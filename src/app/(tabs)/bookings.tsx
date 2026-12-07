import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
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
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import { bookingService } from '@/services/api';

/* ------------------------------------------------------------------ */
/* Config + helpers                                                    */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
const TABS = ['upcoming', 'completed', 'cancelled'] as const;
type Tab = (typeof TABS)[number];
type Colors = Record<string, string>;

const shortId = (id: any) => {
  const s = String(id ?? '');
  return s.length > 8 ? s.slice(0, 8).toUpperCase() : s;
};

const formatPrice = (p: any) => {
  if (p == null || p === '') return null;
  if (typeof p === 'number') return `${CURRENCY}${p}`;
  const s = String(p).trim();
  return /^\d+(\.\d+)?$/.test(s) ? `${CURRENCY}${s}` : s;
};

const shopIdOf = (b: any) => b.shopId ?? b.shop_id ?? null;

const openDirections = (b: any) => {
  const query = encodeURIComponent(`${b.shopName ?? ''} ${b.address ?? ''}`.trim());
  Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${query}`).catch(() => {});
};

const statusTone = (status: string, isDark: boolean) => {
  if (status === 'upcoming')
    return { dot: '#10B981', bg: isDark ? '#052E22' : '#ECFDF5', fg: isDark ? '#6EE7B7' : '#047857' };
  if (status === 'completed')
    return { dot: '#3B82F6', bg: isDark ? '#0B1E3F' : '#EFF6FF', fg: isDark ? '#93C5FD' : '#1D4ED8' };
  return { dot: '#BD003D', bg: isDark ? '#3A1522' : '#FCE0E6', fg: '#BD003D' };
};

/* ------------------------------------------------------------------ */
/* Booking card                                                        */
/* ------------------------------------------------------------------ */

function BookingCard({
  booking,
  colors,
  isDarkMode,
  cardShadow,
  onCancel,
  onRebook,
}: {
  booking: any;
  colors: Colors;
  isDarkMode: boolean;
  cardShadow: object;
  onCancel: () => void;
  onRebook: () => void;
}) {
  const tone = statusTone(booking.status, isDarkMode);
  const price = formatPrice(booking.totalPrice);
  const serviceNames = (booking.services ?? []).map((s: any) => s.name).join(', ');

  return (
    <View
      className="rounded-[28px] p-3 mb-4"
      style={{ backgroundColor: colors.card, ...cardShadow }}
    >
      {/* photo */}
      <View className="rounded-[20px] overflow-hidden" style={{ height: 150 }}>
        {booking.shopImage ? (
          <Image source={{ uri: booking.shopImage }} className="w-full h-full" resizeMode="cover" />
        ) : (
          <View
            className="w-full h-full items-center justify-center"
            style={{ backgroundColor: colors.soft }}
          >
            <MaterialCommunityIcons name="storefront-outline" size={34} color={colors.muted} />
          </View>
        )}

        <View
          className="absolute top-3 left-3 flex-row items-center rounded-full px-3 py-1.5"
          style={{ backgroundColor: isDarkMode ? 'rgba(24,24,27,0.92)' : 'rgba(255,255,255,0.95)' }}
        >
          <View className="h-2 w-2 rounded-full mr-1.5" style={{ backgroundColor: tone.dot }} />
          <Text className="font-extrabold text-[10px] tracking-wider" style={{ color: colors.text }}>
            {String(booking.status).toUpperCase()}
          </Text>
        </View>

        <View
          className="absolute top-3 right-3 rounded-full px-3 py-1.5"
          style={{ backgroundColor: 'rgba(24,24,27,0.8)' }}
        >
          <Text className="text-white font-bold text-[10px]">#{shortId(booking.id)}</Text>
        </View>
      </View>

      <View className="px-2 pt-3.5 pb-1">
        {/* shop + price */}
        <View className="flex-row items-center mb-3.5">
          <View className="flex-1 mr-3">
            <Text
              className="font-extrabold text-[17px]"
              style={{ color: colors.text }}
              numberOfLines={1}
            >
              {booking.shopName}
            </Text>
            {booking.address ? (
              <View className="flex-row items-center mt-1">
                <Feather name="map-pin" size={12} color={colors.muted} />
                <Text
                  className="flex-1 text-[12px] ml-1.5"
                  style={{ color: colors.muted }}
                  numberOfLines={1}
                >
                  {booking.address}
                </Text>
              </View>
            ) : null}
          </View>

          {price ? (
            <View className="rounded-full px-3.5 py-1.5" style={{ backgroundColor: colors.pink }}>
              <Text className="font-extrabold text-[13px]" style={{ color: colors.accent }}>
                {price}
              </Text>
            </View>
          ) : null}
        </View>

        {/* date / time */}
        <View
          className="flex-row items-center rounded-2xl px-4 py-3.5 mb-3.5"
          style={{ backgroundColor: colors.soft }}
        >
          <View className="flex-row items-center flex-1">
            <View
              className="h-9 w-9 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="calendar" size={15} color={colors.accent} />
            </View>
            <View className="ml-3">
              <Text className="text-[10px] font-bold tracking-wider" style={{ color: colors.muted }}>
                DATE
              </Text>
              <Text className="font-extrabold text-[13px]" style={{ color: colors.text }}>
                {booking.date}
              </Text>
            </View>
          </View>

          <View style={{ width: 1, height: 34, backgroundColor: colors.border }} />

          <View className="flex-row items-center flex-1 ml-4">
            <View
              className="h-9 w-9 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="clock" size={15} color={colors.accent} />
            </View>
            <View className="ml-3">
              <Text className="text-[10px] font-bold tracking-wider" style={{ color: colors.muted }}>
                TIME
              </Text>
              <Text className="font-extrabold text-[13px]" style={{ color: colors.text }}>
                {booking.time}
              </Text>
            </View>
          </View>
        </View>

        {/* barber + services */}
        {booking.barberName || serviceNames ? (
          <View
            className="flex-row items-center pt-3.5 pb-1"
            style={{ borderTopWidth: 1, borderTopColor: colors.border }}
          >
            {booking.barberAvatar ? (
              <Image
                source={{ uri: booking.barberAvatar }}
                className="h-10 w-10 rounded-full mr-3"
                style={{ backgroundColor: colors.soft }}
              />
            ) : (
              <View
                className="h-10 w-10 rounded-full items-center justify-center mr-3"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="user" size={17} color={colors.muted} />
              </View>
            )}
            <View className="flex-1">
              {booking.barberName ? (
                <Text className="font-bold text-[13px]" style={{ color: colors.text }}>
                  {booking.barberName}
                </Text>
              ) : null}
              {serviceNames ? (
                <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                  {serviceNames}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* actions */}
        <View className="flex-row gap-2.5 mt-3.5">
          {booking.status === 'upcoming' ? (
            <>
              <Pressable
                onPress={() => openDirections(booking)}
                className="h-12 w-12 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="navigation" size={17} color={colors.text} />
              </Pressable>
              <Pressable
                onPress={onCancel}
                className="flex-1 flex-row items-center justify-center rounded-full active:opacity-90"
                style={{ backgroundColor: colors.soft, height: 48 }}
              >
                <Feather name="x-circle" size={15} color={colors.text} />
                <Text className="ml-2 font-extrabold text-[13px]" style={{ color: colors.text }}>
                  Cancel Appointment
                </Text>
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={onRebook}
              className="flex-1 flex-row items-center justify-center rounded-full active:opacity-90"
              style={{ backgroundColor: colors.accent, height: 48 }}
            >
              <Feather name="rotate-ccw" size={15} color="#FFFFFF" />
              <Text className="ml-2 text-white font-extrabold text-[13px]">
                {booking.status === 'completed' ? 'Book Again' : 'Rebook'}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function BookingsScreen() {
  const params = useLocalSearchParams<{ showSuccess?: string; bookingId?: string }>();
  const { isDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    track: isDarkMode ? '#27272A' : '#EDEAEA',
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

  const [isSuccessPopupVisible, setIsSuccessPopupVisible] = useState(
    params.showSuccess === 'true'
  );
  const [activeTab, setActiveTab] = useState<Tab>('upcoming');
  const [cancelModalBookingId, setCancelModalBookingId] = useState<string | null>(null);

  const popAnim = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (params.showSuccess === 'true') {
      setIsSuccessPopupVisible(true);
      popAnim.setValue(0);
      progressAnim.setValue(1);

      Animated.spring(popAnim, {
        toValue: 1,
        friction: 6,
        tension: 80,
        useNativeDriver: true,
      }).start();

      Animated.timing(progressAnim, {
        toValue: 0,
        duration: 3200,
        useNativeDriver: false,
      }).start(({ finished }: { finished?: boolean }) => {
        if (finished) {
          setIsSuccessPopupVisible(false);
          setActiveTab('upcoming');
        }
      });
    }
  }, [params.showSuccess, popAnim, progressAnim]);

  const [bookings, setBookings] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBanner = (type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 3800);
  };

  useEffect(() => () => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
  }, []);

  /* ---- load bookings (and reload whenever the tab is focused) ---- */
  const loadBookings = useCallback(async () => {
    setLoadError(null);
    try {
      const { data, error } = await bookingService.getBookings();
      if (error) throw new Error(typeof error === 'string' ? error : (error as any).message);

      const normalized = (Array.isArray(data) ? data : []).map((b: any) => {
        let status = b.status || 'upcoming';
        if (status === 'upcoming' && b.created_at) {
          const createdAtTime = new Date(b.created_at).getTime();
          const twentyFourHoursAgo = Date.now() - 24 * 60 * 60 * 1000;
          if (createdAtTime < twentyFourHoursAgo) {
            status = 'completed';
            supabase.from('bookings').update({ status: 'completed' }).eq('id', b.id).then();
          }
        }
        return {
          id: b.id,
          shopId: b.shop_id || b.shopId,
          shopName: b.shop_name || b.shopName || 'Barbershop',
          shopImage: b.shop_image || b.shopImage || 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=400&auto=format&fit=crop',
          barberName: b.barber_name || b.barberName || 'Master Barber',
          barberAvatar: b.barber_avatar || b.barberAvatar || 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?q=80&w=400&auto=format&fit=crop',
          serviceName: b.service_name || b.serviceName || 'Grooming Service',
          services: Array.isArray(b.services) ? b.services : [{ name: b.service_name || 'Grooming Service', duration: b.service_duration || '30 mins', price: b.total_price || 350 }],
          date: b.date || 'Today',
          time: b.time || '11:30 AM',
          totalPrice: b.total_price || b.totalPrice || '₹350.00',
          paymentStatus: b.payment_status || b.paymentStatus || 'Pay at Shop',
          status,
          address: b.address || 'Kolhapur',
        };
      });

      setBookings(normalized);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Bookings load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load your appointments.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        if (active) setIsLoading((prev) => prev && true);
        await loadBookings();
        if (active) setIsLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [loadBookings])
  );

  const onRefresh = async () => {
    setIsRefreshing(true);
    await loadBookings();
    setIsRefreshing(false);
  };

  /* ---- cancel (saved to Supabase, rolled back if it fails) ---- */
  const handleCancelBooking = async (bookingId: string) => {
    const previous = bookings;
    setCancelling(true);
    setBookings((prev) =>
      prev.map((b) => (String(b.id) === String(bookingId) ? { ...b, status: 'cancelled' } : b))
    );
    setCancelModalBookingId(null);

    const { data, error } = await supabase
      .from('bookings')
      .update({ status: 'cancelled' })
      .eq('id', bookingId)
      .select('id');

    setCancelling(false);

    if (error || !data || data.length === 0) {
      setBookings(previous);
      showBanner(
        'error',
        error?.message ?? 'Could not cancel this appointment. Please try again.'
      );
      return;
    }
    showBanner('success', 'Appointment cancelled.');
  };

  const handleRebook = (b: any) => {
    const shopId = shopIdOf(b);
    if (shopId) {
      router.push({ pathname: '/slot', params: { shopId: String(shopId), shopName: b.shopName } });
    } else {
      router.push('/(tabs)');
    }
  };

  /* ---- derived data ---- */
  const counts = useMemo(
    () => ({
      upcoming: bookings.filter((b) => b.status === 'upcoming').length,
      completed: bookings.filter((b) => b.status === 'completed').length,
      cancelled: bookings.filter((b) => b.status === 'cancelled').length,
    }),
    [bookings]
  );

  const filteredBookings = useMemo(
    () => bookings.filter((b) => b.status === activeTab),
    [bookings, activeTab]
  );

  // booking shown in the "confirmed" popup: the one passed in, else the newest upcoming
  const successBooking = useMemo(() => {
    if (params.bookingId) {
      const match = bookings.find((b) => String(b.id) === String(params.bookingId));
      if (match) return match;
    }
    const upcoming = bookings.filter((b) => b.status === 'upcoming');
    return upcoming.length > 0 ? upcoming[upcoming.length - 1] : null;
  }, [bookings, params.bookingId]);

  const closeSuccess = () => {
    setIsSuccessPopupVisible(false);
    setActiveTab('upcoming');
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-center justify-between mb-4">
          <View>
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              My Appointments
            </Text>
          </View>

          <Pressable
            onPress={() => router.push('/notifications')}
            className="h-11 w-11 rounded-full items-center justify-center active:opacity-80"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="bell" size={19} color={colors.text} />
          </Pressable>
        </View>

        {/* TABS */}
        <View className="flex-row rounded-full p-1.5" style={{ backgroundColor: colors.track }}>
          {TABS.map((tab) => {
            const on = activeTab === tab;
            return (
              <Pressable
                key={tab}
                onPress={() => setActiveTab(tab)}
                className="flex-1 flex-row items-center justify-center rounded-full py-3"
                style={
                  on
                    ? { backgroundColor: colors.card, ...cardShadow }
                    : undefined
                }
              >
                <Text
                  className="font-bold text-[13px] capitalize"
                  style={{ color: on ? colors.text : colors.muted }}
                >
                  {tab}
                </Text>
                {counts[tab] > 0 ? (
                  <View
                    className="ml-1.5 min-w-[20px] h-5 rounded-full items-center justify-center px-1.5"
                    style={{ backgroundColor: on ? colors.accent : colors.border }}
                  >
                    <Text
                      className="font-extrabold text-[10px]"
                      style={{ color: on ? '#FFFFFF' : colors.muted }}
                    >
                      {counts[tab]}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        {/* BANNER */}
        {banner ? (
          <View
            className="flex-row items-center rounded-2xl px-4 py-3 mt-3"
            style={{
              backgroundColor: banner.type === 'success' ? '#ECFDF5' : colors.pink,
            }}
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

      {/* LIST */}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 50 }}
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
              Loading your appointments...
            </Text>
          </View>
        ) : loadError ? (
          <View
            className="rounded-2xl p-5 items-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="wifi-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load appointments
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
        ) : filteredBookings.length === 0 ? (
          <View
            className="items-center rounded-[28px] px-8 py-14"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <View
              className="h-16 w-16 rounded-full items-center justify-center mb-4"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="calendar" size={26} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
              No {activeTab} appointments
            </Text>
            <Text className="text-[13px] text-center leading-[19px]" style={{ color: colors.muted }}>
              {activeTab === 'upcoming'
                ? 'Ready for a fresh cut? Explore shops and reserve your slot.'
                : `You currently have no ${activeTab} bookings.`}
            </Text>

            {activeTab === 'upcoming' ? (
              <Pressable
                onPress={() => router.push('/(tabs)')}
                className="rounded-full px-6 py-3.5 mt-5 active:opacity-90"
                style={{ backgroundColor: colors.accent }}
              >
                <Text className="text-white font-extrabold text-[13px]">Explore Barbers</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          filteredBookings.map((booking) => (
            <BookingCard
              key={booking.id}
              booking={booking}
              colors={colors}
              isDarkMode={isDarkMode}
              cardShadow={cardShadow}
              onCancel={() => setCancelModalBookingId(String(booking.id))}
              onRebook={() => handleRebook(booking)}
            />
          ))
        )}
      </ScrollView>

      {/* CANCEL MODAL */}
      <Modal
        visible={!!cancelModalBookingId}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelModalBookingId(null)}
      >
        <View className="flex-1 items-center justify-center px-5">
          <Pressable
            onPress={() => setCancelModalBookingId(null)}
            className="absolute inset-0 bg-black/60"
          />
          <View
            className="w-full items-center rounded-[28px] p-6"
            style={{ backgroundColor: colors.card }}
          >
            <View
              className="h-14 w-14 rounded-full items-center justify-center mb-4"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="alert-triangle" size={24} color={colors.accent} />
            </View>

            <Text className="font-extrabold text-[19px] mb-1.5" style={{ color: colors.text }}>
              Cancel Appointment?
            </Text>
            <Text
              className="text-[13px] text-center leading-[19px] mb-6"
              style={{ color: colors.muted }}
            >
              Are you sure you want to cancel this booking? This action cannot be undone.
            </Text>

            <View className="flex-row gap-2.5 w-full">
              <Pressable
                onPress={() => setCancelModalBookingId(null)}
                className="flex-1 items-center rounded-full py-4"
                style={{ backgroundColor: colors.soft }}
              >
                <Text className="font-extrabold text-[13px]" style={{ color: colors.text }}>
                  Keep Booking
                </Text>
              </Pressable>

              <Pressable
                onPress={() => cancelModalBookingId && handleCancelBooking(cancelModalBookingId)}
                disabled={cancelling}
                className="flex-1 items-center rounded-full py-4"
                style={{ backgroundColor: colors.accent, opacity: cancelling ? 0.7 : 1 }}
              >
                <Text className="text-white font-extrabold text-[13px]">Yes, Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* BOOKING CONFIRMED POPUP */}
      <Modal
        visible={isSuccessPopupVisible}
        transparent
        animationType="fade"
        onRequestClose={closeSuccess}
      >
        <View className="flex-1 items-center justify-center px-5">
          <Pressable onPress={closeSuccess} className="absolute inset-0 bg-black/60" />
          <Animated.View
            className="w-full items-center rounded-[32px] p-6 overflow-hidden relative"
            style={{
              backgroundColor: colors.card,
              transform: [
                {
                  scale: popAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.85, 1],
                  }),
                },
              ],
              opacity: popAnim,
              ...cardShadow,
            }}
          >
            {/* Auto-closing progress indicator bar */}
            <View className="absolute top-0 left-0 right-0 h-1.5" style={{ backgroundColor: '#D1FAE5' }}>
              <Animated.View
                className="h-full bg-emerald-500"
                style={{
                  width: progressAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0%', '100%'],
                  }),
                }}
              />
            </View>

            {/* Glowing Success Icon Circle */}
            <View
              className="h-20 w-20 rounded-full items-center justify-center mb-4 mt-2"
              style={{ backgroundColor: '#D1FAE5' }}
            >
              <View className="h-14 w-14 rounded-full items-center justify-center bg-emerald-500">
                <Feather name="check" size={32} color="#FFFFFF" />
              </View>
            </View>

            <Text
              className="font-black text-[24px] mb-1.5 text-center"
              style={{ color: colors.text }}
            >
              Booking Confirmed!
            </Text>
            <Text
              className="text-[13px] text-center leading-[20px] mb-5 px-2"
              style={{ color: colors.muted }}
            >
              {successBooking
                ? `Your appointment at ${successBooking.shopName} is all set.`
                : 'Your appointment has been successfully registered.'}
            </Text>

            {successBooking ? (
              <View
                className="w-full rounded-[22px] p-4 mb-5 border"
                style={{ backgroundColor: colors.soft, borderColor: colors.border }}
              >
                <View className="flex-row justify-between mb-2">
                  <Text className="text-[12px] font-bold" style={{ color: colors.muted }}>
                    BOOKING ID
                  </Text>
                  <Text className="font-extrabold text-[12px]" style={{ color: colors.text }}>
                    #{shortId(successBooking.id)}
                  </Text>
                </View>
                <View className="flex-row justify-between mb-2">
                  <Text className="text-[12px] font-bold" style={{ color: colors.muted }}>
                    DATE & TIME
                  </Text>
                  <Text className="font-extrabold text-[12px]" style={{ color: colors.text }}>
                    {successBooking.date} • {successBooking.time}
                  </Text>
                </View>
                <View className="flex-row justify-between">
                  <Text className="text-[12px] font-bold" style={{ color: colors.muted }}>
                    PAYMENT
                  </Text>
                  <Text className="font-black text-[12px] uppercase" style={{ color: '#047857' }}>
                    {successBooking.paymentMethod ?? 'Pay at Shop'}
                  </Text>
                </View>
              </View>
            ) : null}

            <Pressable
              onPress={closeSuccess}
              className="w-full items-center rounded-full py-4 active:opacity-90"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-extrabold text-[15px]">Done</Text>
            </Pressable>
          </Animated.View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}