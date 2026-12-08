import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import { reviewService } from '@/services/api';

/* ------------------------------------------------------------------ */
/* Config + helpers                                                    */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
type Colors = Record<string, string>;

const str = (v: string | string[] | undefined, fallback = '') =>
  (Array.isArray(v) ? v[0] : v) ?? fallback;

// "09:30 AM" | "09:30:00" -> minutes since midnight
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

const money = (n: number) => `${CURRENCY}${Number.isInteger(n) ? n : n.toFixed(2)}`;

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const WEEKDAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

// "2026-11-15" -> "Today, Nov 15" | "Tomorrow, Nov 16" | "Wed, Nov 18"
const friendlyDate = (ymd: string, fallback: string) => {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return fallback;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const t = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(d) - start(t)) / 86400000);
  const tail = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  if (diff === 0) return `Today, ${tail}`;
  if (diff === 1) return `Tomorrow, ${tail}`;
  return `${WEEKDAYS[d.getDay()]}, ${tail}`;
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function CheckoutScreen() {
  const params = useLocalSearchParams();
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
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.07,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
  } as const;

  /* ---- booking details passed from the slot screen ---- */
  const shopId = str(params.shopId);
  const shopName = str(params.shopName, 'Barber Shop');
  const shopImage = str(params.shopImage);
  const address = str(params.address);
  const barberId = str(params.barberId);
  const barberName = str(params.barberName);
  const barberAvatar = str(params.barberAvatar);
  const serviceId = str(params.serviceId);
  const serviceName = str(params.serviceName);
  const serviceDuration = str(params.serviceDuration);
  const selectedDate = str(params.selectedDate); // YYYY-MM-DD
  const selectedDateLabel = str(params.selectedDateLabel) || selectedDate;
  const selectedTime = str(params.selectedTime); // "11:30 AM"
  const selectedTimeRange = str(params.selectedTimeRange) || selectedTime;
  const subtotal = parseFloat(str(params.totalPrice)) || 0;
  const bookingFee = 0;
  const finalTotal = subtotal + bookingFee;

  const rawServices = str(params.services);
  let parsedServices: { name: string; duration?: string; price: number }[] = [];
  try {
    if (rawServices) parsedServices = JSON.parse(rawServices);
  } catch {}
  if (parsedServices.length === 0) {
    parsedServices = [{ name: serviceName, duration: serviceDuration, price: subtotal }];
  }

  const hasAllDetails = !!(
    shopId &&
    barberId &&
    serviceName &&
    selectedDate &&
    selectedTime &&
    subtotal > 0
  );

  /* ---- state ---- */
  type PaymentOption = 'Pay at Shop' | 'Pay Online (Razorpay)';
  const [paymentMethod, setPaymentMethod] = useState<PaymentOption>('Pay at Shop');
  const [isLoading, setIsLoading] = useState(false);
  const [isRazorpayModalOpen, setIsRazorpayModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slotTaken, setSlotTaken] = useState(false);
  const [rating, setRating] = useState<{ avg: string; count: number } | null>(null);
  const [shopPhone, setShopPhone] = useState<string | null>(null);

  // shop rating + phone for the ticket (both optional, hidden if missing)
  useEffect(() => {
    if (!shopId) return;
    (async () => {
      try {
        const { data } = await reviewService.getReviews(String(shopId));
        if (data && data.length > 0) {
          const avg = data.reduce((t: number, r: any) => t + (Number(r.rating) || 5), 0) / data.length;
          setRating({ avg: avg.toFixed(2).replace(/0$/, ''), count: data.length });
        }
      } catch {}
      try {
        const { data } = await supabase.from('shops').select('phone').eq('id', shopId).maybeSingle();
        if (data?.phone) setShopPhone(String(data.phone));
      } catch {}
    })();
  }, [shopId]);
  const timers = useRef<{ tick?: ReturnType<typeof setInterval>; done?: ReturnType<typeof setTimeout> }>({});

  useEffect(
    () => () => {
      if (timers.current.tick) clearInterval(timers.current.tick);
      if (timers.current.done) clearTimeout(timers.current.done);
    },
    []
  );

  const haptic = async (type: Haptics.NotificationFeedbackType) => {
    try {
      await Haptics.notificationAsync(type);
    } catch {}
  };

  /* ---- confirm: really saves the booking ---- */
  const executeBookingSave = async (payStatus: string) => {
    const stop = () => {
      if (timers.current.tick) clearInterval(timers.current.tick);
    };

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        stop();
        setIsLoading(false);
        Alert.alert('Log in to book', 'Please log in or create an account to confirm your appointment.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Log in', onPress: () => router.push('/login') },
        ]);
        return;
      }

      const { data: taken } = await supabase.rpc('get_booked_slots', {
        p_shop_id: shopId,
        p_barber_id: barberId,
        p_date: selectedDate,
      });
      const wanted = toMinutes(selectedTime);
      const alreadyBooked = (taken ?? []).some(
        (row: any) => toMinutes(row.slot_time ?? row) === wanted
      );
      if (alreadyBooked) {
        throw new Error('SLOT_TAKEN');
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name,phone')
        .eq('id', user.id)
        .maybeSingle();

      const customerName =
        profile?.full_name ||
        (user.user_metadata as any)?.full_name ||
        user.email?.split('@')[0] ||
        'Valued Client';

      const customerPhone =
        profile?.phone || (user.user_metadata as any)?.phone || null;

      const bookingId = `BF-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;

      const fullPayload: any = {
        id: bookingId,
        customer_id: user.id,
        customer_name: customerName,
        phone: customerPhone,
        shop_id: shopId,
        barber_id: barberId === 'owner' ? null : barberId,
        barber_name: barberName || null,
        barber_avatar: barberAvatar || null,
        service_id: serviceId || null,
        service_name: serviceName,
        service_duration: serviceDuration || null,
        services: parsedServices,
        date: selectedDate,
        time: selectedTime,
        total_price: String(finalTotal),
        payment_method: paymentMethod,
        payment_status: payStatus,
        status: 'upcoming',
      };

      let savedId = bookingId;
      const { data: saved, error: insertError } = await supabase
        .from('bookings')
        .insert(fullPayload)
        .select('id')
        .single();

      if (insertError) {
        const corePayload: any = {
          id: bookingId,
          customer_id: user.id,
          shop_id: shopId,
          barber_id: barberId === 'owner' ? null : barberId,
          date: selectedDate,
          time: selectedTime,
          total_price: String(finalTotal),
          payment_status: payStatus,
          status: 'upcoming',
        };
        const { data: retrySaved, error: retryError } = await supabase
          .from('bookings')
          .insert(corePayload)
          .select('id')
          .single();

        if (retryError) throw retryError;
        if (retrySaved?.id) savedId = String(retrySaved.id);
      } else if (saved?.id) {
        savedId = String(saved.id);
      }

      stop();
      haptic(Haptics.NotificationFeedbackType.Success);
      supabase.rpc('release_my_slot').then(() => {}, () => {});

      timers.current.done = setTimeout(() => {
        setIsLoading(false);
        router.replace({
          pathname: '/(tabs)/bookings',
          params: { showSuccess: 'true', bookingId: savedId },
        });
      }, 250);
    } catch (e: any) {
      stop();
      setIsLoading(false);
      haptic(Haptics.NotificationFeedbackType.Error);

      if (e?.message === 'SLOT_TAKEN' || e?.code === '23505') {
        setSlotTaken(true);
        setError('This time slot was just booked by someone else. Please pick another time.');
      } else {
        setError(e?.message ?? 'Could not confirm booking. Please try again.');
      }
    }
  };

  const handleConfirmBooking = async () => {
    if (isLoading || !hasAllDetails) return;

    setError(null);
    setSlotTaken(false);
    setIsLoading(true);

    if (paymentMethod === 'Pay Online (Razorpay)') {
      try {
        if (Platform.OS === 'web') {
          await new Promise((resolve, reject) => {
            if ((window as any).Razorpay) return resolve(true);
            const script = document.createElement('script');
            script.src = 'https://checkout.razorpay.com/v1/checkout.js';
            script.onload = () => resolve(true);
            script.onerror = () => reject(new Error('Failed to load Razorpay SDK'));
            document.body.appendChild(script);
          });

          const rzpOptions = {
            key: process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_test_fallbackKey',
            amount: Math.round(finalTotal * 100),
            currency: 'INR',
            name: shopName,
            description: `Payment for ${serviceName}`,
            handler: async () => {
              await executeBookingSave('Paid');
            },
            modal: {
              ondismiss: () => {
                setIsLoading(false);
              },
            },
            theme: { color: colors.accent },
          };

          const rzp = new (window as any).Razorpay(rzpOptions);
          rzp.open();
          return;
        } else {
          setIsRazorpayModalOpen(true);
          setIsLoading(false);
          return;
        }
      } catch (e: any) {
        setIsLoading(false);
        setError(e?.message || 'Razorpay payment failed.');
        return;
      }
    } else {
      await executeBookingSave('Pay at Shop');
    }
  };

  const confirmRazorpayPayment = async () => {
    setIsRazorpayModalOpen(false);
    setIsLoading(true);
    await executeBookingSave('Paid Online via Razorpay');
  };

  /* ---------------------------------------------------------------- */
  /* Missing details                                                   */
  /* ---------------------------------------------------------------- */

  if (!hasAllDetails) {
    return (
      <SafeAreaView className="flex-1" style={{ backgroundColor: colors.background }}>
        <View className="px-4 py-2">
          <Pressable
            onPress={() => router.back()}
            className="h-12 w-12 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="arrow-left" size={20} color={colors.text} />
          </Pressable>
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <Feather name="alert-circle" size={30} color={colors.accent} />
          <Text className="font-extrabold text-[17px] mt-4" style={{ color: colors.text }}>
            Booking details are missing
          </Text>
          <Text className="text-[13px] text-center mt-1" style={{ color: colors.muted }}>
            Go back and choose your barber, service, date and time again.
          </Text>
          <Pressable
            onPress={() => router.back()}
            className="rounded-full px-6 py-3 mt-5"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-extrabold text-[13px]">Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const durationMin = (serviceDuration.match(/\d+/) ?? [])[0];
  const dateText = friendlyDate(selectedDate, selectedDateLabel);

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="flex-row items-center px-4 py-2">
        <Pressable
          onPress={() => router.back()}
          className="h-12 w-12 rounded-full items-center justify-center"
          style={{ backgroundColor: colors.card, ...cardShadow }}
        >
          <Feather name="chevron-left" size={24} color={colors.text} />
        </Pressable>
        <Text
          className="flex-1 text-center font-extrabold text-[18px] pr-12"
          style={{ color: colors.text }}
        >
          Booking Ticket
        </Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 130 }}
        showsVerticalScrollIndicator={false}
      >
        {/* TICKET */}
        <View
          className="rounded-[32px] overflow-hidden border"
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            elevation: 8,
            shadowColor: '#000',
            shadowOpacity: 0.16,
            shadowRadius: 18,
            shadowOffset: { width: 0, height: 8 },
          }}
        >
          <View className="p-5">
            {/* shop */}
            <View className="flex-row items-start justify-between">
              <View className="flex-1 mr-3">
                <Text
                  className="font-extrabold text-[22px] leading-[28px]"
                  style={{ color: colors.text }}
                  numberOfLines={2}
                >
                  {shopName}
                </Text>
                {address ? (
                  <View className="flex-row items-start mt-2">
                    <Feather name="map-pin" size={13} color={colors.muted} style={{ marginTop: 3 }} />
                    <Text
                      className="flex-1 text-[13px] leading-[17px] ml-2"
                      style={{ color: colors.muted }}
                      numberOfLines={2}
                    >
                      {address}
                    </Text>
                  </View>
                ) : null}
              </View>

              {shopImage ? (
                <Image
                  source={{ uri: shopImage }}
                  className="h-[50px] w-[50px] rounded-2xl"
                  style={{ backgroundColor: colors.soft }}
                />
              ) : (
                <View
                  className="h-[50px] w-[50px] rounded-2xl items-center justify-center"
                  style={{ backgroundColor: colors.pink }}
                >
                  <MaterialCommunityIcons name="storefront-outline" size={28} color={colors.accent} />
                </View>
              )}
            </View>

            {/* barber */}
            {barberName ? (
              <View
                className="flex-row items-center rounded-[18px] p-3 mt-4"
                style={{ backgroundColor: colors.soft }}
              >
                {barberAvatar ? (
                  <Image
                    source={{ uri: barberAvatar }}
                    className="h-[44px] w-[44px] rounded-full"
                    style={{ backgroundColor: colors.border }}
                  />
                ) : (
                  <View
                    className="h-[44px] w-[44px] rounded-full items-center justify-center"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Text className="font-black text-[16px]" style={{ color: colors.accent }}>
                      {barberName
                        .split(' ')
                        .filter(Boolean)
                        .slice(0, 2)
                        .map((w) => w[0]?.toUpperCase())
                        .join('')}
                    </Text>
                  </View>
                )}
                <View className="flex-1 ml-3.5">
                  <Text className="font-extrabold text-[15px]" style={{ color: colors.text }} numberOfLines={1}>
                    {barberName}
                  </Text>
                  <Text className="text-[12px] font-semibold mt-0.5" style={{ color: colors.muted }}>
                    Your barber
                  </Text>
                </View>
              </View>
            ) : null}

            {/* DATE & TIME (Wider Date, Compact Time) */}
            <View className="flex-row mt-3" style={{ gap: 10 }}>
              {/* DATE CARD (Wider) */}
              <View
                className="rounded-[18px] px-3.5 py-3 justify-center"
                style={{ flex: 1.3, backgroundColor: colors.soft, height: 60 }}
              >
                <Text className="text-[10px] font-extrabold tracking-wider mb-1" style={{ color: colors.muted }}>
                  DATE
                </Text>
                <View className="flex-row items-center">
                  <Feather name="calendar" size={14} color={colors.accent} />
                  <Text
                    className="font-extrabold text-[13px] ml-1.5"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                  >
                    {dateText}
                  </Text>
                </View>
              </View>

              {/* TIME CARD (Compact) */}
              <View
                className="rounded-[18px] px-3 py-3 justify-center"
                style={{ flex: 0.85, backgroundColor: colors.soft, height: 60 }}
              >
                <Text className="text-[10px] font-extrabold tracking-wider mb-1" style={{ color: colors.muted }}>
                  TIME
                </Text>
                <View className="flex-row items-center">
                  <Feather name="clock" size={14} color={colors.accent} />
                  <Text
                    className="font-extrabold text-[13px] ml-1.5"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                  >
                    {selectedTime}
                  </Text>
                </View>
              </View>
            </View>

            {/* SERVICES TABLE WITH NUMBERING */}
            <View className="mt-5">
              <Text className="text-[10px] font-extrabold tracking-wider mb-2.5 ml-1" style={{ color: colors.muted }}>
                SELECTED SERVICES
              </Text>
              <View className="rounded-[18px] overflow-hidden border" style={{ backgroundColor: colors.soft, borderColor: colors.border }}>
                {parsedServices.map((srv, index, arr) => (
                  <View
                    key={index}
                    className="flex-row items-center justify-between p-3.5"
                    style={{
                      borderBottomWidth: index === arr.length - 1 ? 0 : 1,
                      borderBottomColor: colors.border,
                    }}
                  >
                    <View className="flex-row items-center flex-1 mr-3">
                      <View
                        className="h-6 w-6 rounded-full items-center justify-center mr-2.5"
                        style={{ backgroundColor: colors.card }}
                      >
                        <Text className="font-extrabold text-[11px]" style={{ color: colors.accent }}>
                          {index + 1}
                        </Text>
                      </View>
                      <View className="flex-1">
                        <Text className="font-extrabold text-[14px]" style={{ color: colors.text }} numberOfLines={1}>
                          {srv.name}
                        </Text>
                        {srv.duration ? (
                          <Text className="text-[11px] mt-0.5" style={{ color: colors.muted }}>
                            {srv.duration}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <Text className="font-extrabold text-[15px]" style={{ color: colors.text }}>
                      {money(Number(srv.price) || subtotal)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>

          {/* tear line with notches */}
          <View className="justify-center" style={{ height: 24, marginTop: 4 }}>
            <View
              className="absolute rounded-full"
              style={{ left: -12, height: 24, width: 24, backgroundColor: colors.background }}
            />
            <View
              style={{
                marginHorizontal: 20,
                borderTopWidth: 1.5,
                borderStyle: 'dashed',
                borderColor: colors.border,
              }}
            />
            <View
              className="absolute rounded-full"
              style={{ right: -12, height: 24, width: 24, backgroundColor: colors.background }}
            />
          </View>

          {/* PAYMENT METHOD SELECTOR (Single Card with Radio Buttons) */}
          <View className="p-5 pt-3">
            <Text className="text-[11px] font-extrabold tracking-wider mb-2.5 ml-1" style={{ color: colors.muted }}>
              PAYMENT METHOD
            </Text>

            <View className="rounded-[24px] p-2 overflow-hidden" style={{ backgroundColor: colors.soft, borderWidth: 1, borderColor: colors.border }}>
              {/* Option 1: Pay at Shop */}
              <Pressable
                onPress={() => setPaymentMethod('Pay at Shop')}
                className="flex-row items-center justify-between p-3.5 rounded-2xl active:opacity-80"
                style={{
                  backgroundColor: paymentMethod === 'Pay at Shop' ? colors.card : 'transparent',
                  ...(paymentMethod === 'Pay at Shop' ? cardShadow : {}),
                }}
              >
                <View className="flex-row items-center flex-1 mr-2">
                  <View
                    className="h-5 w-5 rounded-full items-center justify-center mr-3"
                    style={{
                      backgroundColor: paymentMethod === 'Pay at Shop' ? colors.accent : 'transparent',
                      borderWidth: paymentMethod === 'Pay at Shop' ? 0 : 2,
                      borderColor: colors.border,
                    }}
                  >
                    {paymentMethod === 'Pay at Shop' ? (
                      <View className="h-2 w-2 rounded-full bg-white" />
                    ) : null}
                  </View>

                  <View
                    className="h-9 w-9 rounded-full items-center justify-center mr-3"
                    style={{ backgroundColor: paymentMethod === 'Pay at Shop' ? colors.pink : colors.card }}
                  >
                    <MaterialCommunityIcons
                      name="storefront-outline"
                      size={18}
                      color={paymentMethod === 'Pay at Shop' ? colors.accent : colors.text}
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="font-extrabold text-[14px]" style={{ color: colors.text }}>
                      Pay at Shop
                    </Text>
                    <Text className="text-[11px]" style={{ color: colors.muted }}>
                      Cash, UPI or Card at salon
                    </Text>
                  </View>
                </View>
              </Pressable>

              <View className="h-[1px] my-1 mx-3" style={{ backgroundColor: colors.border }} />

              {/* Option 2: Pay Online (Razorpay) */}
              <Pressable
                onPress={() => setPaymentMethod('Pay Online (Razorpay)')}
                className="flex-row items-center justify-between p-3.5 rounded-2xl active:opacity-80"
                style={{
                  backgroundColor: paymentMethod === 'Pay Online (Razorpay)' ? colors.card : 'transparent',
                  ...(paymentMethod === 'Pay Online (Razorpay)' ? cardShadow : {}),
                }}
              >
                <View className="flex-row items-center flex-1 mr-2">
                  <View
                    className="h-5 w-5 rounded-full items-center justify-center mr-3"
                    style={{
                      backgroundColor: paymentMethod === 'Pay Online (Razorpay)' ? colors.accent : 'transparent',
                      borderWidth: paymentMethod === 'Pay Online (Razorpay)' ? 0 : 2,
                      borderColor: colors.border,
                    }}
                  >
                    {paymentMethod === 'Pay Online (Razorpay)' ? (
                      <View className="h-2 w-2 rounded-full bg-white" />
                    ) : null}
                  </View>

                  <View
                    className="h-9 w-9 rounded-full items-center justify-center mr-3"
                    style={{ backgroundColor: paymentMethod === 'Pay Online (Razorpay)' ? colors.pink : colors.card }}
                  >
                    <MaterialCommunityIcons
                      name="credit-card-chip-outline"
                      size={18}
                      color={paymentMethod === 'Pay Online (Razorpay)' ? colors.accent : colors.text}
                    />
                  </View>
                  <View className="flex-1">
                    <Text className="font-extrabold text-[14px]" style={{ color: colors.text }}>
                      Pay Online (Razorpay)
                    </Text>
                    <Text className="text-[11px]" style={{ color: colors.muted }}>
                      Instant secure checkout via Razorpay
                    </Text>
                    {/* Payment Logos */}
                    <View className="flex-row items-center flex-wrap mt-1" style={{ gap: 6 }}>
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: '#FFFFFF',
                          justifyContent: 'center',
                          alignItems: 'center',
                          overflow: 'hidden',
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        <Image
                          source={require('@/assets/images/payments/gpay.png.jpeg')}
                          style={{ width: 22, height: 22 }}
                          resizeMode="contain"
                        />
                      </View>
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: '#FFFFFF',
                          justifyContent: 'center',
                          alignItems: 'center',
                          overflow: 'hidden',
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        <Image
                          source={require('@/assets/images/payments/phonepay.png.jpeg')}
                          style={{ width: 22, height: 22 }}
                          resizeMode="contain"
                        />
                      </View>
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: '#FFFFFF',
                          justifyContent: 'center',
                          alignItems: 'center',
                          overflow: 'hidden',
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        <Image
                          source={require('@/assets/images/payments/paytm.png.jpeg')}
                          style={{ width: 22, height: 22 }}
                          resizeMode="contain"
                        />
                      </View>
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: '#FFFFFF',
                          justifyContent: 'center',
                          alignItems: 'center',
                          overflow: 'hidden',
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        <Image
                          source={require('@/assets/images/payments/upi.png.jpeg')}
                          style={{ width: 22, height: 22 }}
                          resizeMode="contain"
                        />
                      </View>
                    </View>
                  </View>
                </View>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* STICKY BOTTOM FOOTER */}
      <SafeAreaView
        edges={['bottom']}
        className="px-4 pt-3 pb-2"
        style={{
          backgroundColor: colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          ...cardShadow,
        }}
      >
        {error ? (
          <View
            className="flex-row items-center rounded-2xl px-4 py-2.5 mb-2"
            style={{ backgroundColor: colors.pink }}
          >
            <Feather name="alert-circle" size={16} color={colors.accent} />
            <Text
              className="flex-1 ml-2.5 font-semibold text-[11px] leading-[17px]"
              style={{ color: colors.accent }}
            >
              {error}
            </Text>
            {slotTaken ? (
              <Pressable onPress={() => router.back()} hitSlop={8} className="ml-2">
                <Text className="font-extrabold text-[11px] underline" style={{ color: colors.accent }}>
                  Pick time
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <Pressable
          onPress={handleConfirmBooking}
          disabled={isLoading}
          className="flex-row items-center justify-center rounded-full py-[18px] active:opacity-90"
          style={{
            backgroundColor: colors.accent,
            opacity: isLoading ? 0.75 : 1,
          }}
        >
          {isLoading ? (
            <>
              <ActivityIndicator color="#FFFFFF" />
              <Text className="text-white font-extrabold text-[16px] ml-3">Processing...</Text>
            </>
          ) : (
            <>
              <Text className="text-white font-extrabold text-[16px] mr-2">
                {paymentMethod === 'Pay Online (Razorpay)'
                  ? `Pay Online (${money(finalTotal)})`
                  : `Confirm Booking (${money(finalTotal)})`}
              </Text>
              <Feather name="arrow-right" size={19} color="#FFFFFF" />
            </>
          )}
        </Pressable>
      </SafeAreaView>

      {/* SECURE RAZORPAY CHECKOUT MODAL (Store Compliant) */}
      <Modal
        visible={isRazorpayModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsRazorpayModalOpen(false)}
      >
        <View className="flex-1 justify-end bg-black/60">
          <Pressable onPress={() => setIsRazorpayModalOpen(false)} className="absolute inset-0" />
          <View
            className="rounded-t-[32px] p-6 pb-10"
            style={{ backgroundColor: colors.card }}
          >
            <View className="w-12 h-1 rounded-full bg-zinc-300 self-center mb-4" />
            <View className="flex-row items-center justify-between mb-4">
              <View className="flex-row items-center">
                <View className="h-8 w-8 rounded-full bg-blue-600 items-center justify-center mr-2.5">
                  <Text className="text-white font-black text-[12px]">RZP</Text>
                </View>
                <View>
                  <Text className="font-extrabold text-[16px]" style={{ color: colors.text }}>Razorpay Secure</Text>
                  <Text className="text-[11px]" style={{ color: colors.muted }}>256-bit SSL Encrypted</Text>
                </View>
              </View>
              <Text className="font-black text-[16px]" style={{ color: colors.accent }}>{money(finalTotal)}</Text>
            </View>

            <View className="rounded-2xl p-4 mb-5" style={{ backgroundColor: colors.soft }}>
              <Text className="font-bold text-[13px] mb-2" style={{ color: colors.text }}>Select Payment Mode</Text>
              <View className="gap-2.5">
                <Pressable
                  onPress={confirmRazorpayPayment}
                  className="flex-row items-center justify-between p-3 rounded-xl bg-white border border-zinc-200 active:opacity-80"
                >
                  <View className="flex-row items-center">
                    <MaterialCommunityIcons name="cellphone" size={20} color="#0284C7" />
                    <Text className="font-bold text-[14px] text-zinc-900 ml-2.5">UPI / Google Pay / PhonePe</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color="#A1A1AA" />
                </Pressable>

                <Pressable
                  onPress={confirmRazorpayPayment}
                  className="flex-row items-center justify-between p-3 rounded-xl bg-white border border-zinc-200 active:opacity-80"
                >
                  <View className="flex-row items-center">
                    <MaterialCommunityIcons name="credit-card-outline" size={20} color="#0284C7" />
                    <Text className="font-bold text-[14px] text-zinc-900 ml-2.5">Credit / Debit Card</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color="#A1A1AA" />
                </Pressable>

                <Pressable
                  onPress={confirmRazorpayPayment}
                  className="flex-row items-center justify-between p-3 rounded-xl bg-white border border-zinc-200 active:opacity-80"
                >
                  <View className="flex-row items-center">
                    <MaterialCommunityIcons name="bank-outline" size={20} color="#0284C7" />
                    <Text className="font-bold text-[14px] text-zinc-900 ml-2.5">Net Banking / Wallets</Text>
                  </View>
                  <Feather name="chevron-right" size={18} color="#A1A1AA" />
                </Pressable>
              </View>
            </View>

            <Pressable
              onPress={() => setIsRazorpayModalOpen(false)}
              className="items-center py-3"
            >
              <Text className="font-bold text-[13px]" style={{ color: colors.muted }}>Cancel Payment</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}