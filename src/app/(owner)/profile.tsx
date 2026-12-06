import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';
import AddressPicker, { PickedLocation } from '@/components/AddressPicker';

/* ------------------------------------------------------------------ */
/* Config + helpers                                                    */
/* ------------------------------------------------------------------ */

const IMAGE_BUCKET = 'shop-images';
type Colors = Record<string, string>;
type ShopType = 'mens' | 'womens' | 'unisex';
type Time = { h: number; m: number; p: 'AM' | 'PM' };

const SHOP_TYPES: { id: ShopType; label: string }[] = [
  { id: 'unisex', label: 'Unisex' },
  { id: 'mens', label: 'Men' },
  { id: 'womens', label: 'Women' },
];

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']; // 0 = Mon ... 6 = Sun

// suggestions only: the owner can also type their own amenities
const COMMON_AMENITIES = [
  'Air Conditioning',
  'High-Speed Wi-Fi',
  'Beverages (Coffee/Drinks)',
  'Waiting Lounge & TV',
  'In-Shop Card & Cash',
  'Free Customer Parking',
  'Wheelchair Accessible',
  'Kid Friendly',
];

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (t: Time) => `${pad(t.h)}:${pad(t.m)} ${t.p}`;
const toDbTime = (t: Time) => {
  let h = t.h % 12;
  if (t.p === 'PM') h += 12;
  return `${pad(h)}:${pad(t.m)}:00`;
};
const fromDbTime = (v: string | null | undefined, fallback: Time): Time => {
  if (!v) return fallback;
  const [hh, mm] = String(v).split(':');
  const h24 = parseInt(hh, 10);
  if (isNaN(h24)) return fallback;
  return { h: h24 % 12 === 0 ? 12 : h24 % 12, m: parseInt(mm ?? '0', 10) || 0, p: h24 >= 12 ? 'PM' : 'AM' };
};

/* ---------- time picker (no native dependency) ---------- */

function Stepper({
  value,
  onUp,
  onDown,
  colors,
}: {
  value: string;
  onUp: () => void;
  onDown: () => void;
  colors: Colors;
}) {
  return (
    <View className="items-center mx-3">
      <Pressable onPress={onUp} className="p-2">
        <Feather name="chevron-up" size={24} color={colors.text} />
      </Pressable>
      <Text className="font-extrabold text-[30px] my-1" style={{ color: colors.text }}>
        {value}
      </Text>
      <Pressable onPress={onDown} className="p-2">
        <Feather name="chevron-down" size={24} color={colors.text} />
      </Pressable>
    </View>
  );
}

function TimePickerModal({
  title,
  initial,
  onClose,
  onSave,
  colors,
}: {
  title: string;
  initial: Time;
  onClose: () => void;
  onSave: (t: Time) => void;
  colors: Colors;
}) {
  const [t, setT] = useState<Time>(initial);
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center px-6">
        <Pressable onPress={onClose} className="absolute inset-0 bg-black/50" />
        <View className="w-full rounded-[28px] p-6" style={{ backgroundColor: colors.card }}>
          <Text className="font-extrabold text-[18px] mb-4" style={{ color: colors.text }}>
            {title}
          </Text>
          <View className="flex-row items-center justify-center mb-5">
            <Stepper
              colors={colors}
              value={pad(t.h)}
              onUp={() => setT({ ...t, h: t.h === 12 ? 1 : t.h + 1 })}
              onDown={() => setT({ ...t, h: t.h === 1 ? 12 : t.h - 1 })}
            />
            <Text className="font-extrabold text-[30px]" style={{ color: colors.text }}>
              :
            </Text>
            <Stepper
              colors={colors}
              value={pad(t.m)}
              onUp={() => setT({ ...t, m: (t.m + 5) % 60 })}
              onDown={() => setT({ ...t, m: (t.m + 55) % 60 })}
            />
            <Stepper
              colors={colors}
              value={t.p}
              onUp={() => setT({ ...t, p: t.p === 'AM' ? 'PM' : 'AM' })}
              onDown={() => setT({ ...t, p: t.p === 'AM' ? 'PM' : 'AM' })}
            />
          </View>
          <View className="flex-row gap-3">
            <Pressable
              onPress={onClose}
              className="flex-1 rounded-full py-4 items-center"
              style={{ backgroundColor: colors.soft }}
            >
              <Text className="font-bold" style={{ color: colors.text }}>
                Cancel
              </Text>
            </Pressable>
            <Pressable
              onPress={() => onSave(t)}
              className="flex-1 rounded-full py-4 items-center"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="font-bold text-white">Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function SectionLabel({ text, colors }: { text: string; colors: Colors }) {
  return (
    <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
      {text}
    </Text>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function OwnerProfileScreen() {
  const { isDarkMode, toggleDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#A8A2A5',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    chip: isDarkMode ? '#27272A' : '#ECE8E8',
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
  const [shopId, setShopId] = useState<string | null>(null);
  const [owner, setOwner] = useState<{ name: string; email: string } | null>(null);
  const [loggedIn, setLoggedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /* ---- editable form ---- */
  const [shopName, setShopName] = useState('');
  const [location, setLocation] = useState<PickedLocation | null>(null);
  const [about, setAbout] = useState('');
  const [shopType, setShopType] = useState<ShopType>('unisex');
  const [opens, setOpens] = useState<Time>({ h: 9, m: 0, p: 'AM' });
  const [closes, setCloses] = useState<Time>({ h: 9, m: 0, p: 'PM' });
  const [activeDays, setActiveDays] = useState<number[]>([0, 1, 2, 3, 4, 5]);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [customAmenity, setCustomAmenity] = useState('');
  const [coverUrl, setCoverUrl] = useState<string | null>(null); // saved url
  const [pendingCover, setPendingCover] = useState<string | null>(null); // local uri, uploaded on save
  const [timeTarget, setTimeTarget] = useState<'opens' | 'closes' | null>(null);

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

  /* ---- load the logged-in owner's shop ---- */
  const loadShop = useCallback(async () => {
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
      setOwner({
        name: user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'Shop owner',
        email: user.email ?? '',
      });

      const { data, error } = await supabase
        .from('shops')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: true })
        .limit(1);
      if (error) throw error;

      const s: any = data?.[0];
      if (!s) {
        setShopId(null);
        return;
      }

      setShopId(String(s.id));
      setShopName(s.name ?? '');
      setLocation(
        s.address
          ? {
              address: s.address,
              latitude: s.latitude,
              longitude: s.longitude,
              placeId: s.place_id,
            }
          : null
      );
      setAbout(s.description ?? '');
      setShopType((s.shop_type as ShopType) ?? 'unisex');
      setOpens(fromDbTime(s.opens_at, { h: 9, m: 0, p: 'AM' }));
      setCloses(fromDbTime(s.closes_at, { h: 9, m: 0, p: 'PM' }));
      setActiveDays(Array.isArray(s.active_days) ? s.active_days : [0, 1, 2, 3, 4, 5]);
      setAmenities(Array.isArray(s.amenities) ? s.amenities : []);
      setCoverUrl(s.cover_image_url ?? s.image_urls?.[0] ?? null);
      setPendingCover(null);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Profile load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load your shop.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await loadShop();
        if (active) setIsLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [loadShop])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadShop();
    setRefreshing(false);
  };

  /* ---- toggles ---- */
  const toggleAmenity = (a: string) =>
    setAmenities((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const addCustomAmenity = () => {
    const v = customAmenity.trim().slice(0, 40);
    if (!v) return;
    setAmenities((prev) => (prev.some((x) => x.toLowerCase() === v.toLowerCase()) ? prev : [...prev, v]));
    setCustomAmenity('');
  };

  const toggleDay = (i: number) =>
    setActiveDays((prev) => (prev.includes(i) ? prev.filter((d) => d !== i) : [...prev, i].sort()));

  // common suggestions + anything the shop already has (including custom ones)
  const amenityOptions = [...COMMON_AMENITIES, ...amenities.filter((a) => !COMMON_AMENITIES.includes(a))];

  /* ---- cover photo ---- */
  const pickCover = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return Alert.alert('Permission needed', 'Allow photo access to change your cover photo.');
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [16, 9],
      quality: 0.8,
    });
    if (!result.canceled) setPendingCover(result.assets[0].uri);
  };

  const uploadCover = async (userId: string, uri: string) => {
    const res = await fetch(uri);
    const buffer = await res.arrayBuffer();
    const ext = (uri.split('.').pop() || 'jpg').split('?')[0].toLowerCase();
    const path = `${userId}/cover-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, buffer, {
      contentType: ext === 'png' ? 'image/png' : 'image/jpeg',
    });
    if (error) throw error;
    return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
  };

  /* ---- save ---- */
  const handleSave = async () => {
    if (!shopId) return;
    if (!shopName.trim()) return showBanner('error', 'Shop name is required.');
    if (!location) return showBanner('error', 'Select your shop address from the suggestions.');
    if (activeDays.length === 0) return showBanner('error', 'Select at least one active day.');

    setSaving(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('You are logged out. Please log in again.');

      let newCover = coverUrl;
      if (pendingCover) newCover = await uploadCover(user.id, pendingCover);

      const { data, error } = await supabase
        .from('shops')
        .update({
          name: shopName.trim(),
          address: location.address,
          latitude: location.latitude,
          longitude: location.longitude,
          place_id: location.placeId,
          description: about.trim() || null,
          shop_type: shopType,
          opens_at: toDbTime(opens),
          closes_at: toDbTime(closes),
          active_days: activeDays,
          amenities,
          ...(newCover ? { cover_image_url: newCover } : {}),
        })
        .eq('id', shopId)
        .select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('You do not have permission to edit this shop.');

      setCoverUrl(newCover);
      setPendingCover(null);
      try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}
      showBanner('success', 'Shop profile saved.');
    } catch (e: any) {
      if (__DEV__) {
        console.log('Profile save failed:', e);
      }
      showBanner('error', e?.message ?? 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace('/login');
  };

  const initials =
    (owner?.name ?? '')
      .split(' ')
      .filter(Boolean)
      .map((n) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase() || 'OW';

  const cover = pendingCover ?? coverUrl;

  /* ---------------------------------------------------------------- */
  /* Gate states                                                       */
  /* ---------------------------------------------------------------- */

  if (!isLoading && (!loggedIn || (!loadError && !shopId))) {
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
            {loggedIn ? 'No shop registered yet' : 'Log in to manage your shop'}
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
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* HEADER */}
        <View className="px-4 pt-3 pb-3">
          <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
            Shop Profile
          </Text>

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
          keyboardShouldPersistTaps="handled"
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
                Loading your shop...
              </Text>
            </View>
          ) : loadError ? (
            <View className="rounded-2xl p-5 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <Feather name="wifi-off" size={26} color={colors.accent} />
              <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
                Could not load your shop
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
              {/* OWNER CARD */}
              <View
                className="flex-row items-center rounded-[28px] p-5 mb-4"
                style={{ backgroundColor: colors.card, ...cardShadow }}
              >
                <View
                  className="h-16 w-16 rounded-full items-center justify-center"
                  style={{ backgroundColor: colors.accent }}
                >
                  <Text className="text-white font-extrabold text-[20px]">{initials}</Text>
                </View>
                <View className="ml-4 flex-1">
                  <Text className="font-extrabold text-[17px]" style={{ color: colors.text }} numberOfLines={1}>
                    {owner?.name}
                  </Text>
                  <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                    {owner?.email}
                  </Text>
                  <View className="flex-row items-center mt-2">
                    <View className="h-2 w-2 rounded-full mr-1.5" style={{ backgroundColor: '#10B981' }} />
                    <Text className="font-bold text-[10px]" style={{ color: isDarkMode ? '#6EE7B7' : '#047857' }}>
                      Shop Owner
                    </Text>
                  </View>
                </View>
              </View>

              {/* SHOP INFO CARD */}
              <View className="rounded-[28px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
                <Text className="font-extrabold text-[17px] mb-4" style={{ color: colors.text }}>
                  Shop Information
                </Text>

                {/* cover */}
                <SectionLabel text="COVER PHOTO" colors={colors} />
                <View className="rounded-[22px] overflow-hidden mb-3" style={{ height: 160, backgroundColor: colors.soft }}>
                  {cover ? (
                    <Image source={{ uri: cover }} className="w-full h-full" resizeMode="cover" />
                  ) : (
                    <View className="w-full h-full items-center justify-center">
                      <MaterialCommunityIcons name="storefront-outline" size={34} color={colors.muted} />
                    </View>
                  )}
                  <Pressable
                    onPress={pickCover}
                    className="absolute right-3 bottom-3 flex-row items-center rounded-full bg-white px-4 py-2.5"
                  >
                    <Feather name="camera" size={15} color="#242124" />
                    <Text className="ml-2 font-bold text-[12px]" style={{ color: '#242124' }}>
                      {cover ? 'Change Cover' : 'Add Cover'}
                    </Text>
                  </Pressable>
                </View>
                {pendingCover ? (
                  <Text className="text-[11px] mb-3" style={{ color: colors.accent }}>
                    New photo will upload when you save.
                  </Text>
                ) : null}

                <SectionLabel text="SHOP NAME" colors={colors} />
                <View className="rounded-xl px-4 mb-4 justify-center" style={{ backgroundColor: colors.soft, height: 48 }}>
                  <TextInput
                    value={shopName}
                    onChangeText={setShopName}
                    placeholder="Your shop name"
                    placeholderTextColor={colors.placeholder}
                    autoCapitalize="words"
                    className="text-[15px] font-semibold p-0"
                    style={{ color: colors.text }}
                  />
                </View>

                <SectionLabel text="ADDRESS" colors={colors} />
                <View className="rounded-xl mb-4 overflow-hidden" style={{ backgroundColor: colors.soft }}>
                  <AddressPicker value={location} onChange={setLocation} colors={colors} />
                </View>

                <SectionLabel text="ABOUT THE SHOP" colors={colors} />
                <View className="rounded-xl p-4 mb-1" style={{ backgroundColor: colors.soft }}>
                  <TextInput
                    value={about}
                    onChangeText={(t) => setAbout(t.slice(0, 300))}
                    placeholder="Tell clients what makes your shop special..."
                    placeholderTextColor={colors.placeholder}
                    multiline
                    textAlignVertical="top"
                    className="text-[14px] leading-[21px] p-0"
                    style={{ color: colors.text, minHeight: 72 }}
                  />
                </View>
                <Text className="text-[11px] text-right mb-4" style={{ color: colors.muted }}>
                  {about.length}/300
                </Text>

                <SectionLabel text="SHOP TYPE" colors={colors} />
                <View className="flex-row gap-2.5 mb-4">
                  {SHOP_TYPES.map((t) => {
                    const on = shopType === t.id;
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => setShopType(t.id)}
                        className="flex-1 flex-row items-center justify-center rounded-xl py-3.5"
                        style={{ backgroundColor: on ? colors.dark : colors.soft }}
                      >
                        {on ? <Feather name="check" size={13} color={colors.onDark} style={{ marginRight: 4 }} /> : null}
                        <Text className="font-bold text-[12px]" style={{ color: on ? colors.onDark : colors.muted }}>
                          {t.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <SectionLabel text="OPERATING HOURS" colors={colors} />
                <View className="flex-row gap-2.5 mb-4">
                  {(
                    [
                      { key: 'opens', label: 'Opens', value: opens },
                      { key: 'closes', label: 'Closes', value: closes },
                    ] as const
                  ).map((item) => (
                    <Pressable
                      key={item.key}
                      onPress={() => setTimeTarget(item.key)}
                      className="flex-1 flex-row items-center rounded-xl px-4 py-3"
                      style={{ backgroundColor: colors.soft }}
                    >
                      <Feather name="clock" size={18} color={colors.accent} />
                      <View className="ml-3">
                        <Text className="text-[11px]" style={{ color: colors.muted }}>
                          {item.label}
                        </Text>
                        <Text className="font-extrabold text-[14px]" style={{ color: colors.text }}>
                          {formatTime(item.value)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </View>

                <SectionLabel text="ACTIVE DAYS" colors={colors} />
                <View className="flex-row justify-between mb-4">
                  {DAYS.map((d, i) => {
                    const on = activeDays.includes(i);
                    return (
                      <Pressable
                        key={i}
                        onPress={() => toggleDay(i)}
                        className="h-[38px] w-[38px] rounded-full items-center justify-center"
                        style={{ backgroundColor: on ? colors.dark : colors.chip }}
                      >
                        <Text className="font-extrabold text-[13px]" style={{ color: on ? colors.onDark : colors.muted }}>
                          {d}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <SectionLabel text="AMENITIES" colors={colors} />
                <View className="flex-row flex-wrap gap-2 mb-3">
                  {amenityOptions.map((a) => {
                    const on = amenities.includes(a);
                    return (
                      <Pressable
                        key={a}
                        onPress={() => toggleAmenity(a)}
                        className="flex-row items-center rounded-full px-3.5 py-2.5"
                        style={{
                          backgroundColor: on ? colors.dark : colors.soft,
                        }}
                      >
                        <Feather
                          name={on ? 'check' : 'plus'}
                          size={13}
                          color={on ? colors.onDark : colors.muted}
                        />
                        <Text
                          className="ml-1.5 font-semibold text-[12px]"
                          style={{ color: on ? colors.onDark : colors.muted }}
                        >
                          {a}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View className="flex-row items-center mb-6">
                  <View className="flex-1 rounded-xl px-4 justify-center" style={{ backgroundColor: colors.soft, height: 44 }}>
                    <TextInput
                      value={customAmenity}
                      onChangeText={setCustomAmenity}
                      placeholder="Add your own amenity"
                      placeholderTextColor={colors.placeholder}
                      onSubmitEditing={addCustomAmenity}
                      returnKeyType="done"
                      maxLength={40}
                      className="text-[14px] font-semibold p-0"
                      style={{ color: colors.text }}
                    />
                  </View>
                  <Pressable
                    onPress={addCustomAmenity}
                    className="h-11 w-11 rounded-full items-center justify-center ml-2.5"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Feather name="plus" size={18} color={colors.accent} />
                  </Pressable>
                </View>

                <Pressable
                  onPress={handleSave}
                  disabled={saving}
                  className="items-center rounded-full py-[18px] active:opacity-90"
                  style={{ backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-white font-extrabold text-[15px]">Save Shop Profile</Text>
                  )}
                </Pressable>
              </View>

              {/* DARK MODE */}
              <View
                className="flex-row items-center justify-between rounded-[24px] p-4 mb-3"
                style={{ backgroundColor: colors.card, ...cardShadow }}
              >
                <View className="flex-row items-center flex-1 mr-3">
                  <View className="h-11 w-11 rounded-full items-center justify-center" style={{ backgroundColor: colors.pink }}>
                    <Feather name={isDarkMode ? 'moon' : 'sun'} size={18} color={colors.accent} />
                  </View>
                  <View className="ml-3 flex-1">
                    <Text className="font-extrabold text-[14px]" style={{ color: colors.text }}>
                      Dark Mode
                    </Text>
                    <Text className="text-[12px]" style={{ color: colors.muted }}>
                      {isDarkMode ? 'Currently enabled' : 'Currently disabled'}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={isDarkMode}
                  onValueChange={toggleDarkMode}
                  trackColor={{ false: colors.border, true: colors.accent }}
                  thumbColor="#FFFFFF"
                />
              </View>

              {/* LOGOUT */}
              <Pressable
                onPress={handleLogout}
                className="flex-row items-center justify-center rounded-full py-4 active:opacity-90"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="log-out" size={16} color={colors.accent} />
                <Text className="font-extrabold text-[13px] ml-2" style={{ color: colors.accent }}>
                  Log Out
                </Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {timeTarget ? (
        <TimePickerModal
          title={timeTarget === 'opens' ? 'Opening time' : 'Closing time'}
          initial={timeTarget === 'opens' ? opens : closes}
          colors={colors}
          onClose={() => setTimeTarget(null)}
          onSave={(t) => {
            if (timeTarget === 'opens') setOpens(t);
            else setCloses(t);
            setTimeTarget(null);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}