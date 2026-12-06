import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { authService } from '@/services/auth';
import OtpModal from '@/components/OtpModal';
import AsyncStorage from '@react-native-async-storage/async-storage';

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

const DEFAULT_STEP = 1;
const DEFAULT_TOTAL_STEPS = 2;
const AVATAR_BUCKET = 'barber-avatars';
const MIN_PASSWORD = 8;

type MCIcon = keyof typeof MaterialCommunityIcons.glyphMap;

const EXPERIENCE = [
  { id: '1-2', label: '1–2 Years' },
  { id: '3-5', label: '3–5 Years' },
  { id: '5+', label: '5+ Years' },
] as const;
type Experience = (typeof EXPERIENCE)[number]['id'];

const DEFAULT_SPECIALTIES = [
  'Skin Fades',
  'Beard Sculpting',
  'Hot Towel Shave',
  'Designs & Hair Art',
  'Scissor Work',
  'Kids Cuts',
  'Classic Cuts',
  'Hair Coloring',
];

type ShopRow = {
  id: string;
  name: string;
  address: string;
  owner_name: string;
  chairs: number | null;
  cover_image_url: string | null;
  barbers: { count: number }[] | null;
};

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

type Colors = Record<string, string>;

function SectionHeading({
  icon,
  title,
  right,
  colors,
}: {
  icon: MCIcon;
  title: string;
  right?: string;
  colors: Colors;
}) {
  return (
    <View className="flex-row items-center justify-between mb-3 mt-8">
      <View className="flex-row items-center">
        <MaterialCommunityIcons name={icon} size={22} color={colors.accent} />
        <Text
          className="font-extrabold text-[19px] ml-2.5"
          style={{ color: colors.text }}
        >
          {title}
        </Text>
      </View>
      {right ? (
        <Text className="font-bold text-[12px]" style={{ color: colors.accent }}>
          {right}
        </Text>
      ) : null}
    </View>
  );
}

function PillField({
  label,
  icon,
  value,
  onChangeText,
  placeholder,
  colors,
  right,
  ...inputProps
}: {
  label: string;
  icon: MCIcon;
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  colors: Colors;
  right?: React.ReactNode;
} & Omit<React.ComponentProps<typeof TextInput>, 'value' | 'onChangeText'>) {
  return (
    <View className="mb-4">
      <Text
        className="text-[11px] tracking-wider font-medium mb-2"
        style={{ color: colors.muted }}
      >
        {label}
      </Text>
      <View
        className="flex-row items-center rounded-xl px-3"
        style={{ backgroundColor: colors.soft, height: 46 }}
      >
        <MaterialCommunityIcons name={icon} size={20} color={colors.text} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.placeholder}
          className="flex-1 ml-3 text-[15px] font-semibold p-0"
          style={{ color: colors.text }}
          {...inputProps}
        />
        {right}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function BarberSetupScreen() {
  const { isDarkMode } = useTheme();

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

  const { setUser } = useAuth();

  /* ---- form state ---- */
  const [photo, setPhoto] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isOtpVisible, setIsOtpVisible] = useState(false);
  const [createdUser, setCreatedUser] = useState<any>(null);
  const [pendingPhotoUrl, setPendingPhotoUrl] = useState<string | null>(null);
  const [lunchBreak, setLunchBreak] = useState('01:00 PM - 02:00 PM');
  const [maxDailySlots, setMaxDailySlots] = useState('15');
  const [experience, setExperience] = useState<Experience | null>(null);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [customSpecialties, setCustomSpecialties] = useState<string[]>([]);
  const [customDraft, setCustomDraft] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);

  /* ---- shop search ---- */
  const [shopQuery, setShopQuery] = useState('');
  const [sortAZ, setSortAZ] = useState(false);
  const [shops, setShops] = useState<ShopRow[]>([]);
  const [shopsLoading, setShopsLoading] = useState(false);
  const [shopsError, setShopsError] = useState<string | null>(null);
  const [selectedShop, setSelectedShop] = useState<ShopRow | null>(null);

  const [submitting, setSubmitting] = useState(false);

  /* ---- dynamic step + progress ---- */
  const params = useLocalSearchParams<{ step?: string; totalSteps?: string }>();
  const totalSteps = Math.max(
    parseInt(params.totalSteps ?? '', 10) || DEFAULT_TOTAL_STEPS,
    1
  );
  const step = Math.min(
    Math.max(parseInt(params.step ?? '', 10) || DEFAULT_STEP, 1),
    totalSteps
  );

  const checks = [
    photo !== null,
    fullName.trim().length > 0,
    title.trim().length > 0,
    phone.replace(/\D/g, '').length >= 7,
    isEmail(email.trim()),
    password.length >= MIN_PASSWORD,
    experience !== null,
    selectedShop !== null,
    specialties.length > 0,
  ];
  const stepCompletion = checks.filter(Boolean).length / checks.length;
  const progress = Math.round(((step - 1 + stepCompletion) / totalSteps) * 100);

  /* ---- load / search shops from Supabase (debounced) ---- */
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setShopsLoading(true);
      setShopsError(null);

      let q = supabase.from('shops').select('*').limit(15);

      const term = shopQuery.trim().replace(/[%,()]/g, ' ');
      if (term) q = q.or(`name.ilike.%${term}%,address.ilike.%${term}%`);
      q = sortAZ ? q.order('name') : q.order('created_at', { ascending: false });

      const { data, error } = await q;
      if (cancelled) return;

      if (error) {
        if (__DEV__) {
          console.log('Shop search failed:', error);
        }
        setShops([]);
        setShopsError(`Could not load shops: ${error.message}`);
        setShopsLoading(false);
        return;
      }

      const rows = (data ?? []) as any[];

      // count approved barbers per shop (separate query, no FK needed)
      const counts: Record<string, number> = {};
      if (rows.length > 0) {
        const { data: approved, error: countError } = await supabase
          .from('barbers')
          .select('shop_id')
          .eq('status', 'approved')
          .in('shop_id', rows.map((r) => r.id));

        if (countError) {
          if (__DEV__) {
            console.log('Barber count failed:', countError);
          }
        } else {
          (approved ?? []).forEach((b: any) => {
            counts[b.shop_id] = (counts[b.shop_id] ?? 0) + 1;
          });
        }
      }
      if (cancelled) return;

      setShops(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          address: r.address,
          owner_name: r.owner_name,
          chairs: r.chairs ?? null,
          cover_image_url: r.cover_image_url ?? null,
          barbers: [{ count: counts[r.id] ?? 0 }],
        }))
      );
      setShopsLoading(false);
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shopQuery, sortAZ]);

  // keep the chosen shop visible even if it's not in the current results
  const visibleShops =
    selectedShop && !shops.some((s) => s.id === selectedShop.id)
      ? [selectedShop, ...shops]
      : shops;

  /* ---- photo ---- */
  const pickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return Alert.alert('Permission needed', 'Allow photo access to add your portrait.');
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled) setPhoto(result.assets[0].uri);
  };

  /* ---- specialties ---- */
  const allSpecialties = [...DEFAULT_SPECIALTIES, ...customSpecialties];

  const toggleSpecialty = (s: string) =>
    setSpecialties((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
    );

  const addCustomSpecialty = () => {
    const v = customDraft.trim();
    setCustomDraft('');
    setAddingCustom(false);
    if (!v) return;
    const existing = allSpecialties.find((s) => s.toLowerCase() === v.toLowerCase());
    if (existing) {
      setSpecialties((prev) => (prev.includes(existing) ? prev : [...prev, existing]));
      return;
    }
    setCustomSpecialties((prev) => [...prev, v]);
    setSpecialties((prev) => [...prev, v]);
  };

  /* ---- invite shop owner ---- */
  const inviteOwner = async () => {
    try {
      await Share.share({
        message:
          "I'd like to join your barbershop on BookMyStyle. Register your shop so I can link to your roster!",
      });
    } catch {}
  };

  /* ---- validation ---- */
  const validate = () => {
    if (!fullName.trim()) return 'Enter your full legal name.';
    if (!title.trim()) return 'Enter your professional title or specialty.';
    if (phone.replace(/\D/g, '').length < 7) return 'Enter a valid phone number.';
    if (!isEmail(email.trim())) return 'Enter a valid email address.';
    if (password.length < MIN_PASSWORD)
      return `Password must be at least ${MIN_PASSWORD} characters.`;
    if (!experience) return 'Select your experience level.';
    if (!selectedShop) return 'Select the barbershop you work at.';
    if (specialties.length === 0) return 'Pick at least one specialty.';
    return null;
  };

  /* ---- submit ---- */
  const handleSubmit = async () => {
    const problem = validate();
    if (problem) return Alert.alert('Almost there', problem);

    setSubmitting(true);
    try {
      let { data: { user } } = await supabase.auth.getUser();

      if (!user) {
        const { data: auth, error: authError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: { data: { full_name: fullName.trim(), role: 'barber', phone: phone.trim() } },
        });

        if (authError) {
          const { data: signInData } = await supabase.auth.signInWithPassword({
            email: email.trim().toLowerCase(),
            password,
          });
          user = signInData?.user || null;
        } else {
          user = auth.user;
        }
      }

      if (!user) throw new Error('Could not create your account.');
      setCreatedUser(user);

      // Send 6-digit SMS OTP verification code
      await authService.sendOtp(phone.trim());

      // Upload profile photo
      let photoUrl: string | null = photo;
      if (photo) {
        try {
          const res = await fetch(photo);
          const blob = await res.blob();
          const ext = (photo.split('.').pop() || 'jpg').split('?')[0].toLowerCase();
          const path = `${user.id}/avatar-${Date.now()}.${ext}`;

          const { error: uploadError } = await supabase.storage
            .from(AVATAR_BUCKET)
            .upload(path, blob, {
              contentType: ext === 'png' ? 'image/png' : 'image/jpeg',
              upsert: true,
            });
          if (!uploadError) {
            photoUrl = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl || photo;
          }
        } catch (e) {}
      }

      if (photoUrl) {
        try {
          await AsyncStorage.setItem(`@barber_avatar_${user.id}`, photoUrl);
        } catch {}
      }

      setPendingPhotoUrl(photoUrl);
      setIsOtpVisible(true);
    } catch (e: any) {
      Alert.alert('Could not complete signup', e?.message ?? 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSuccess = async (session: any, profile: any) => {
    setIsOtpVisible(false);
    const u = createdUser || session.user;
    if (!u) return;

    try {
      await supabase.from('barbers').insert({
        user_id: u.id,
        shop_id: selectedShop!.id,
        status: 'approved',
        full_name: fullName.trim(),
        title: title.trim(),
        name: fullName.trim(),
        role: title.trim(),
        phone: phone.trim(),
        email: email.trim().toLowerCase(),
        experience,
        specialties,
        photo_url: pendingPhotoUrl,
        avatar_url: pendingPhotoUrl,
        lunch_break: lunchBreak.trim() || '01:00 PM - 02:00 PM',
        max_daily_slots: parseInt(maxDailySlots, 10) || 15,
      });

      setUser({
        id: u.id,
        fullName: fullName.trim(),
        email: email.trim(),
        role: 'barber',
        phone: phone.trim(),
      });

      Alert.alert('Roster request submitted', `You are now linked with ${selectedShop!.name}.`);
      router.replace('/(employee)/schedule');
    } catch (e: any) {
      Alert.alert('Error completing setup', e?.message || 'Please try again.');
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const shopName = selectedShop?.name ?? 'your selected shop';
  const ownerName = selectedShop?.owner_name ?? 'your shop owner';

  return (
    <SafeAreaView
      className="flex-1"
      edges={['top', 'bottom']}
      style={{ backgroundColor: colors.background }}
    >
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* HEADER */}
        {/* HEADER */}
        <View className="flex-row items-center justify-between px-4 py-2">
          <Pressable
            onPress={() => router.back()}
            className="h-12 w-12 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="chevron-left" size={24} color={colors.text} />
          </Pressable>

          <Text className="font-extrabold text-[17px]" style={{ color: colors.text }}>
            Barber Registration
          </Text>

          <View className="w-12" />
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* TITLE */}
          <Text
            className="font-extrabold text-[30px] mt-4 mb-1"
            style={{ color: colors.text }}
          >
            Create Barber Profile
          </Text>
          <Text className="text-[14px] leading-[20px]" style={{ color: colors.muted }}>
            Set up your barber identity and link your profile to your barbershop.
          </Text>

          {/* PHOTO */}
          <View
            className="flex-row items-center rounded-2xl p-4 mt-5"
            style={{ backgroundColor: colors.card }}
          >
            <Pressable onPress={pickPhoto}>
              <View
                className="h-[88px] w-[88px] rounded-full overflow-hidden items-center justify-center"
                style={{ backgroundColor: colors.chip }}
              >
                {photo ? (
                  <Image source={{ uri: photo }} className="w-full h-full" />
                ) : (
                  <Feather name="user" size={36} color={colors.muted} />
                )}
              </View>
              <View
                className="absolute bottom-0 right-0 h-7 w-7 rounded-full items-center justify-center"
                style={{
                  backgroundColor: colors.accent,
                  borderWidth: 2,
                  borderColor: colors.card,
                }}
              >
                <Feather name="camera" size={13} color="#FFFFFF" />
              </View>
            </Pressable>

            <View className="flex-1 ml-4">
              <View className="flex-row items-center">
                <Text className="font-extrabold text-[15px]" style={{ color: colors.text }}>
                  Upload Profile Photo
                </Text>
                {photo ? (
                  <Feather
                    name="check-circle"
                    size={15}
                    color={colors.accent}
                    style={{ marginLeft: 6 }}
                  />
                ) : null}
              </View>
              <Text className="text-[12px] leading-[17px] mt-1" style={{ color: colors.muted }}>
                Clear portraits get booked 2× faster by local clients.
              </Text>
              <Pressable
                onPress={pickPhoto}
                className="self-start flex-row items-center rounded-full px-3.5 py-2 mt-2.5"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="refresh-cw" size={13} color={colors.text} />
                <Text className="ml-2 font-bold text-[12px]" style={{ color: colors.text }}>
                  {photo ? 'Change photo' : 'Upload photo'}
                </Text>
              </Pressable>
            </View>
          </View>

          {/* PERSONAL DETAILS */}
          <SectionHeading icon="card-account-details-outline" title="Personal Details" colors={colors} />
          <View className="rounded-2xl p-4 pb-2" style={{ backgroundColor: colors.card }}>
            <PillField
              label="FULL LEGAL NAME"
              icon="account-outline"
              value={fullName}
              onChangeText={setFullName}
              placeholder="Your full name"
              colors={colors}
              autoCapitalize="words"
            />
            <PillField
              label="PROFESSIONAL TITLE / SPECIALTY"
              icon="content-cut"
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Master Barber & Fade Specialist"
              colors={colors}
              autoCapitalize="words"
            />
            <PillField
              label="PHONE NUMBER"
              icon="phone-outline"
              value={phone}
              onChangeText={setPhone}
              placeholder="+91 98765 43210"
              colors={colors}
              keyboardType="phone-pad"
            />
            <PillField
              label="TIFFIN / LUNCH BREAK TIME"
              icon="clock-outline"
              value={lunchBreak}
              onChangeText={setLunchBreak}
              placeholder="01:00 PM - 02:00 PM"
              colors={colors}
            />
            <PillField
              label="MAX HAIRCUTS / SERVICES PER DAY"
              icon="numeric"
              value={maxDailySlots}
              onChangeText={(t) => setMaxDailySlots(t.replace(/\D/g, ''))}
              placeholder="15"
              colors={colors}
              keyboardType="number-pad"
            />
            <PillField
              label="EMAIL ADDRESS"
              icon="email-outline"
              value={email}
              onChangeText={setEmail}
              placeholder="you@email.com"
              colors={colors}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <PillField
              label="PASSWORD"
              icon="lock-outline"
              value={password}
              onChangeText={setPassword}
              placeholder={`At least ${MIN_PASSWORD} characters`}
              colors={colors}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              right={
                <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={10}>
                  <Feather
                    name={showPassword ? 'eye-off' : 'eye'}
                    size={19}
                    color={colors.muted}
                  />
                </Pressable>
              }
            />

            <Text
              className="text-[11px] tracking-wider font-medium mb-2"
              style={{ color: colors.muted }}
            >
              EXPERIENCE LEVEL
            </Text>
            <View className="flex-row gap-2.5 mb-3">
              {EXPERIENCE.map((e) => {
                const on = experience === e.id;
                return (
                  <Pressable
                    key={e.id}
                    onPress={() => setExperience(e.id)}
                    className="flex-1 flex-row items-center justify-center rounded-xl py-3.5"
                    style={{ backgroundColor: on ? colors.dark : colors.soft }}
                  >
                    {on ? (
                      <Feather
                        name="check"
                        size={14}
                        color={colors.onDark}
                        style={{ marginRight: 5 }}
                      />
                    ) : null}
                    <Text
                      className="font-bold text-[13px]"
                      style={{ color: on ? colors.onDark : colors.muted }}
                    >
                      {e.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* WHERE DO YOU WORK */}
          <SectionHeading
            icon="storefront-outline"
            title="Where do you work?"
            right="Affiliated Shop"
            colors={colors}
          />
          <Text className="text-[13px] leading-[19px] -mt-1 mb-3" style={{ color: colors.muted }}>
            Select the barbershop you are currently cutting at. Your profile will
            be added to the shop's active roster.
          </Text>

          {/* search bar */}
          <View
            className="flex-row items-center rounded-full px-4 mb-3"
            style={{ backgroundColor: colors.card, height: 50 }}
          >
            <Feather name="search" size={18} color={colors.text} />
            <TextInput
              value={shopQuery}
              onChangeText={setShopQuery}
              placeholder="Search registered shops by name or city..."
              placeholderTextColor={colors.placeholder}
              className="flex-1 ml-3 text-[14px] p-0"
              style={{ color: colors.text }}
              autoCorrect={false}
            />
            {shopsLoading ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : (
              <Pressable onPress={() => setSortAZ((v) => !v)} hitSlop={10}>
                <MaterialCommunityIcons
                  name="tune-variant"
                  size={20}
                  color={sortAZ ? colors.accent : colors.muted}
                />
              </Pressable>
            )}
          </View>
          {sortAZ ? (
            <Text className="text-[11px] mb-2 ml-2" style={{ color: colors.accent }}>
              Sorted A–Z
            </Text>
          ) : null}

          {shopsError ? (
            <Text className="text-[12px] mb-3 ml-2" style={{ color: colors.accent }}>
              {shopsError}
            </Text>
          ) : null}

          {/* shop cards */}
          {visibleShops.map((s) => {
            const on = selectedShop?.id === s.id;
            const barberCount = s.barbers?.[0]?.count ?? 0;
            const stats = [
              s.chairs != null ? `${s.chairs} ${s.chairs === 1 ? 'Chair' : 'Chairs'}` : null,
              `${barberCount} ${barberCount === 1 ? 'Barber' : 'Barbers'} active`,
            ]
              .filter(Boolean)
              .join('  •  ');

            return (
              <Pressable
                key={s.id}
                onPress={() => setSelectedShop(on ? null : s)}
                className="rounded-2xl mb-3 overflow-hidden"
                style={{
                  backgroundColor: colors.card,
                  borderWidth: 1.5,
                  borderColor: on ? colors.accent : 'transparent',
                }}
              >
                <View className="flex-row p-3.5">
                  <View
                    className="h-[54px] w-[54px] rounded-xl overflow-hidden items-center justify-center"
                    style={{ backgroundColor: colors.chip }}
                  >
                    {s.cover_image_url ? (
                      <Image
                        source={{ uri: s.cover_image_url }}
                        className="w-full h-full"
                        resizeMode="cover"
                      />
                    ) : (
                      <MaterialCommunityIcons
                        name="storefront-outline"
                        size={24}
                        color={colors.muted}
                      />
                    )}
                  </View>

                  <View className="flex-1 mx-3">
                    <Text
                      className="font-extrabold text-[14px]"
                      style={{ color: colors.text }}
                      numberOfLines={1}
                    >
                      {s.name}
                    </Text>
                    <Text
                      className="text-[12px] mt-0.5"
                      style={{ color: colors.muted }}
                      numberOfLines={1}
                    >
                      {s.address}
                    </Text>
                    <View className="flex-row items-center mt-1.5">
                      <Feather name="user" size={12} color={colors.muted} />
                      <Text
                        className="text-[11px] ml-1.5 flex-1"
                        style={{ color: colors.muted }}
                        numberOfLines={1}
                      >
                        {s.owner_name} (Owner)
                      </Text>
                    </View>
                    <Text className="text-[11px] mt-1" style={{ color: colors.muted }}>
                      {stats}
                    </Text>
                  </View>

                  {on ? (
                    <View
                      className="h-6 w-6 rounded-full items-center justify-center"
                      style={{ backgroundColor: colors.accent }}
                    >
                      <Feather name="check" size={14} color="#FFFFFF" />
                    </View>
                  ) : (
                    <View
                      className="h-6 w-6 rounded-full"
                      style={{ backgroundColor: colors.chip }}
                    />
                  )}
                </View>

                {on ? (
                  <View
                    className="flex-row items-center justify-between px-3.5 py-2.5"
                    style={{ borderTopWidth: 1, borderTopColor: colors.pink }}
                  >
                    <View className="flex-row items-center">
                      <Feather name="check-circle" size={13} color={colors.accent} />
                      <Text
                        className="ml-1.5 font-bold text-[11px]"
                        style={{ color: colors.accent }}
                      >
                        Owner Confirmed on BookMyStyle
                      </Text>
                    </View>
                    <Text className="text-[11px]" style={{ color: colors.muted }}>
                      Instant Sync
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}

          {!shopsLoading && visibleShops.length === 0 && !shopsError ? (
            <Text className="text-[13px] mb-3 ml-2" style={{ color: colors.muted }}>
              No shops found. Try another name or city, or invite your shop owner below.
            </Text>
          ) : null}

          {/* invite owner */}
          <View
            className="flex-row items-center justify-between rounded-2xl px-4 py-3.5"
            style={{ backgroundColor: colors.soft }}
          >
            <View className="flex-row items-center flex-1">
              <Feather name="help-circle" size={16} color={colors.muted} />
              <Text className="ml-2.5 text-[12px]" style={{ color: colors.muted }}>
                Don't see your shop listed?
              </Text>
            </View>
            <Pressable onPress={inviteOwner} hitSlop={8}>
              <Text className="font-bold text-[12px]" style={{ color: colors.accent }}>
                Invite Shop Owner
              </Text>
            </Pressable>
          </View>

          {/* SPECIALTIES */}
          <SectionHeading icon="creation" title="Your Specialties & Skills" colors={colors} />
          <Text className="text-[13px] leading-[19px] -mt-1 mb-3" style={{ color: colors.muted }}>
            Clients browsing the {selectedShop ? selectedShop.name : 'shop'} roster
            will find you by these tags.
          </Text>

          <View className="flex-row flex-wrap gap-2.5">
            {allSpecialties.map((s) => {
              const on = specialties.includes(s);
              return (
                <Pressable
                  key={s}
                  onPress={() => toggleSpecialty(s)}
                  className="flex-row items-center rounded-full px-4 py-2.5"
                  style={{
                    backgroundColor: on ? colors.dark : colors.card,
                    borderWidth: 1,
                    borderColor: on ? colors.dark : colors.border,
                  }}
                >
                  <Feather
                    name={on ? 'check' : 'plus'}
                    size={14}
                    color={on ? colors.onDark : colors.text}
                  />
                  <Text
                    className="ml-2 font-semibold text-[13px]"
                    style={{ color: on ? colors.onDark : colors.text }}
                  >
                    {s}
                  </Text>
                </Pressable>
              );
            })}

            {addingCustom ? (
              <View
                className="flex-row items-center rounded-full px-4"
                style={{
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderColor: colors.accent,
                  height: 42,
                }}
              >
                <TextInput
                  value={customDraft}
                  onChangeText={setCustomDraft}
                  onSubmitEditing={addCustomSpecialty}
                  onBlur={addCustomSpecialty}
                  placeholder="Your specialty"
                  placeholderTextColor={colors.placeholder}
                  autoFocus
                  returnKeyType="done"
                  className="text-[13px] p-0 min-w-[110px]"
                  style={{ color: colors.text }}
                />
              </View>
            ) : (
              <Pressable
                onPress={() => setAddingCustom(true)}
                className="flex-row items-center rounded-full px-4 py-2.5"
                style={{
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: colors.muted,
                }}
              >
                <Feather name="plus" size={14} color={colors.muted} />
                <Text className="ml-2 font-semibold text-[13px]" style={{ color: colors.muted }}>
                  Add your own
                </Text>
              </Pressable>
            )}
          </View>

          {/* SETTLEMENT INFO */}
          <View
            className="flex-row rounded-2xl p-4 mt-7"
            style={{ backgroundColor: colors.card }}
          >
            <MaterialCommunityIcons
              name="cash-multiple"
              size={22}
              color={colors.text}
              style={{ marginRight: 12, marginTop: 2 }}
            />
            <View className="flex-1">
              <Text className="font-extrabold text-[14px] mb-1" style={{ color: colors.text }}>
                Direct Shop Settlement
              </Text>
              <Text className="text-[13px] leading-[19px]" style={{ color: colors.muted }}>
                All client appointment payouts and chair rental / commission
                splits are settled directly in-person with {ownerName} at{' '}
                {shopName}.
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* STICKY FOOTER */}
        <View
          className="px-4 pt-3 pb-1"
          style={{
            backgroundColor: colors.background,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          <Pressable
            onPress={handleSubmit}
            disabled={submitting}
            className="rounded-full py-[18px] flex-row items-center justify-center active:opacity-90"
            style={{ backgroundColor: colors.accent, opacity: submitting ? 0.7 : 1 }}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text className="text-white font-extrabold text-[15px] mr-2">
                  Complete Barber Sign Up
                </Text>
                <Feather name="arrow-right" size={18} color="#FFFFFF" />
              </>
            )}
          </Pressable>

          <Text
            className="text-center text-[11px] leading-[16px] mt-2.5 px-2"
            style={{ color: colors.muted }}
          >
            By signing up, you agree to BookMyStyle Pro Terms and request roster
            addition to{' '}
            <Text className="font-bold" style={{ color: colors.text }}>
              {shopName}
            </Text>
            .
          </Text>

          <View className="flex-row items-center justify-center mt-2 mb-1">
            <Text className="text-[13px]" style={{ color: colors.muted }}>
              Already registered?{' '}
            </Text>
            <Pressable onPress={() => router.push('/login')}>
              <Text className="font-extrabold text-[13px] underline" style={{ color: colors.text }}>
                Barber Login
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <OtpModal
        visible={isOtpVisible}
        phone={phone.trim()}
        onClose={() => setIsOtpVisible(false)}
        onSuccess={handleOtpSuccess}
      />
    </SafeAreaView>
  );
}