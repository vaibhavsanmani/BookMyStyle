import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { authService } from '@/services/auth';
import OtpModal from '@/components/OtpModal';
import AddressPicker, { PickedLocation } from '@/components/AddressPicker';

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */

const CURRENCY = '₹';
const MAX_IMAGES = 6; // first image is the cover
const DEFAULT_STEP = 1; // this screen is the first step of the flow
const DEFAULT_TOTAL_STEPS = 2;
const IMAGE_BUCKET = 'shop-images';

type ShopType = 'mens' | 'womens' | 'unisex';
type MCIcon = keyof typeof MaterialCommunityIcons.glyphMap;

const SHOP_TYPES: {
  id: ShopType;
  title: string;
  subtitle: string;
  icon: MCIcon;
}[] = [
  { id: 'mens', title: "Men's Barber", subtitle: 'Fades & Beards', icon: 'content-cut' },
  { id: 'womens', title: "Women's Salon", subtitle: 'Style & Color', icon: 'face-woman-shimmer-outline' },
  { id: 'unisex', title: 'Unisex Studio', subtitle: 'All Services', icon: 'account-group' },
];

// Mon -> Sun (index 0..6 is what gets stored)
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const AMENITIES = [
  'Air Conditioning',
  'High-Speed Wi-Fi',
  'Beverages (Coffee/Drinks)',
  'Waiting Lounge & TV',
  'In-Shop Card & Cash',
  'Free Customer Parking',
  'Wheelchair Accessible',
  'Kid Friendly',
];

const SERVICE_ICONS: MCIcon[] = [
  'content-cut',
  'brush',
  'spa-outline',
  'razor-double-edge',
];

/* ------------------------------------------------------------------ */
/* Types + helpers                                                     */
/* ------------------------------------------------------------------ */

type Time = { h: number; m: number; p: 'AM' | 'PM' }; // h = 1..12
type Service = { id: string; name: string; duration: number; price: number };

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (t: Time) => `${pad(t.h)}:${pad(t.m)} ${t.p}`;
const toDbTime = (t: Time) => {
  let h = t.h % 12;
  if (t.p === 'PM') h += 12;
  return `${pad(h)}:${pad(t.m)}:00`;
};
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/* ------------------------------------------------------------------ */
/* Small reusable pieces                                               */
/* ------------------------------------------------------------------ */

type Colors = Record<string, string>;

function SectionTitle({
  title,
  right,
  colors,
}: {
  title: string;
  right?: string;
  colors: Colors;
}) {
  return (
    <View className="flex-row items-center justify-between mb-3 mt-7">
      <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
        {title}
      </Text>
      {right ? (
        <Text className="text-[12px]" style={{ color: colors.muted }}>
          {right}
        </Text>
      ) : null}
    </View>
  );
}

function Field({
  icon,
  label,
  value,
  onChangeText,
  placeholder,
  colors,
  last,
  accent,
  isPassword,
  right,
  ...inputProps
}: {
  icon: MCIcon;
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  colors: Colors;
  last?: boolean;
  accent?: boolean;
  isPassword?: boolean;
  right?: React.ReactNode;
} & Omit<React.ComponentProps<typeof TextInput>, 'value' | 'onChangeText'>) {
  const [showPwd, setShowPwd] = useState(false);
  return (
    <View
      className="flex-row items-center px-4 py-3"
      style={{
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: colors.border,
      }}
    >
      <MaterialCommunityIcons
        name={icon}
        size={22}
        color={accent ? colors.accent : colors.text}
        style={{ width: 30 }}
      />
      <View className="flex-1 ml-2">
        <Text
          className="text-[11px] tracking-wider font-medium"
          style={{ color: colors.muted }}
        >
          {label}
        </Text>
        <View className="flex-row items-center justify-between">
          <TextInput
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={colors.placeholder}
            secureTextEntry={isPassword ? !showPwd : inputProps.secureTextEntry}
            className="flex-1 text-[15px] font-semibold p-0 mt-0.5"
            style={{ color: colors.text }}
            {...inputProps}
          />
          {isPassword && (
            <Pressable onPress={() => setShowPwd(!showPwd)} hitSlop={8} className="p-1">
              <Feather name={showPwd ? 'eye-off' : 'eye'} size={18} color={colors.muted} />
            </Pressable>
          )}
        </View>
      </View>
      {right}
    </View>
  );
}

/* ---------- Time picker (no native dependency) ---------- */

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
        <View
          className="w-full rounded-[28px] p-6"
          style={{ backgroundColor: colors.card }}
        >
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

/* ---------- Service editor ---------- */

function ServiceModal({
  initial,
  onClose,
  onSave,
  onDelete,
  colors,
}: {
  initial: Service | null;
  onClose: () => void;
  onSave: (s: Service) => void;
  onDelete?: () => void;
  colors: Colors;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [duration, setDuration] = useState(initial ? String(initial.duration) : '');
  const [price, setPrice] = useState(initial ? String(initial.price) : '');

  const save = () => {
    const d = parseInt(duration, 10);
    const p = parseFloat(price);
    if (!name.trim()) return Alert.alert('Service name is required');
    if (!d || d <= 0) return Alert.alert('Enter a valid duration in minutes');
    if (isNaN(p) || p < 0) return Alert.alert('Enter a valid price');
    onSave({ id: initial?.id ?? uid(), name: name.trim(), duration: d, price: p });
  };

  const inputStyle = {
    backgroundColor: colors.soft,
    color: colors.text,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    fontWeight: '600' as const,
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1 items-center justify-center px-6"
      >
        <Pressable onPress={onClose} className="absolute inset-0 bg-black/50" />
        <View
          className="w-full rounded-[28px] p-6"
          style={{ backgroundColor: colors.card }}
        >
          <View className="flex-row items-center justify-between mb-4">
            <Text className="font-extrabold text-[18px]" style={{ color: colors.text }}>
              {initial ? 'Edit Service' : 'Add Service'}
            </Text>
            <Pressable onPress={onClose} className="p-1">
              <Feather name="x" size={22} color={colors.text} />
            </Pressable>
          </View>

          <Text className="text-[12px] mb-1.5 ml-1" style={{ color: colors.muted }}>
            Service name
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="e.g. Classic Haircut"
            placeholderTextColor={colors.placeholder}
            style={inputStyle}
          />

          <View className="flex-row gap-3 mt-3">
            <View className="flex-1">
              <Text className="text-[12px] mb-1.5 ml-1" style={{ color: colors.muted }}>
                Duration (min)
              </Text>
              <TextInput
                value={duration}
                onChangeText={(v) => setDuration(v.replace(/[^0-9]/g, ''))}
                placeholder="30"
                placeholderTextColor={colors.placeholder}
                keyboardType="number-pad"
                style={inputStyle}
              />
            </View>
            <View className="flex-1">
              <Text className="text-[12px] mb-1.5 ml-1" style={{ color: colors.muted }}>
                Price ({CURRENCY})
              </Text>
              <TextInput
                value={price}
                onChangeText={(v) => setPrice(v.replace(/[^0-9.]/g, ''))}
                placeholder="35"
                placeholderTextColor={colors.placeholder}
                keyboardType="decimal-pad"
                style={inputStyle}
              />
            </View>
          </View>

          <Pressable
            onPress={save}
            className="rounded-full py-4 items-center mt-5"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-extrabold">Save Service</Text>
          </Pressable>

          {onDelete ? (
            <Pressable onPress={onDelete} className="items-center mt-3 py-2">
              <Text className="font-bold" style={{ color: colors.accent }}>
                Delete service
              </Text>
            </Pressable>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function ShopSetupScreen() {
  const { isDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F6F1F1',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#B8B2B5',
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
  const [images, setImages] = useState<string[]>([]); // local uris, [0] = cover
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isOtpVisible, setIsOtpVisible] = useState(false);
  const [createdOwnerUser, setCreatedOwnerUser] = useState<any>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const otpInputRef = useRef<any>(null);
  const [location, setLocation] = useState<PickedLocation | null>(null);
  const [description, setDescription] = useState('');
  const [shopType, setShopType] = useState<ShopType | null>(null);
  const [opens, setOpens] = useState<Time>({ h: 9, m: 0, p: 'AM' });
  const [closes, setCloses] = useState<Time>({ h: 8, m: 0, p: 'PM' });
  const [activeDays, setActiveDays] = useState<number[]>([0, 1, 2, 3, 4, 5]);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [services, setServices] = useState<Service[]>([]);

  /* ---- ui state ---- */
  const [timeTarget, setTimeTarget] = useState<'opens' | 'closes' | null>(null);
  const [serviceEditor, setServiceEditor] = useState<
    { service: Service | null } | null
  >(null);
  const [submitting, setSubmitting] = useState(false);

  /* ---- keep address suggestions visible above the keyboard ---- */
  const scrollRef = useRef<any>(null);
  const [profileCardY, setProfileCardY] = useState(0);
  const [pickerY, setPickerY] = useState(0);
  const [extraBottom, setExtraBottom] = useState(0);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => setExtraBottom(0));
    return () => sub.remove();
  }, []);

  const scrollToAddress = () => {
    setExtraBottom(320); // room to scroll the field up
    setTimeout(() => {
      scrollRef.current?.scrollTo({
        y: Math.max(profileCardY + pickerY - 90, 0),
        animated: true,
      });
    }, 200);
  };

  // Step info can be passed as route params: /shop-setup?step=1&totalSteps=2
  const params = useLocalSearchParams<{ step?: string; totalSteps?: string }>();
  const totalSteps = Math.max(parseInt(params.totalSteps ?? '', 10) || DEFAULT_TOTAL_STEPS, 1);
  const step = Math.min(
    Math.max(parseInt(params.step ?? '', 10) || DEFAULT_STEP, 1),
    totalSteps
  );

  // Progress = finished steps + how much of the current step is filled in
  const checks = [
    images.length > 0,
    shopName.trim().length > 0,
    ownerName.trim().length > 0,
    phone.replace(/\D/g, '').length >= 10,
    isEmail(email.trim()),
    password.trim().length >= 6,
    location !== null,
    shopType !== null,
    activeDays.length > 0,
    services.length > 0,
  ];
  const stepCompletion = checks.filter(Boolean).length / checks.length;
  const progress = Math.round(((step - 1 + stepCompletion) / totalSteps) * 100);

  const remainingSlots = MAX_IMAGES - images.length;

  /* ---- images ---- */
  const pickImages = async (replaceCover = false) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return Alert.alert(
        'Permission needed',
        'Allow photo access to upload your storefront images.'
      );
    }

    const limit = replaceCover ? 1 : Math.max(remainingSlots, 1);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: !replaceCover,
      selectionLimit: limit,
      quality: 0.8,
    });
    if (result.canceled) return;

    const uris = result.assets.map((a) => a.uri);
    if (replaceCover) {
      setImages((prev) => (prev.length ? [uris[0], ...prev.slice(1)] : uris));
    } else {
      setImages((prev) => [...prev, ...uris].slice(0, MAX_IMAGES));
    }
  };

  const removeImage = (index: number) =>
    setImages((prev) => prev.filter((_, i) => i !== index));

  /* ---- toggles ---- */
  const toggleDay = (i: number) =>
    setActiveDays((prev) =>
      prev.includes(i) ? prev.filter((d) => d !== i) : [...prev, i].sort()
    );

  const toggleAmenity = (a: string) =>
    setAmenities((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );

  /* ---- services ---- */
  const saveService = (s: Service) => {
    setServices((prev) =>
      prev.some((x) => x.id === s.id)
        ? prev.map((x) => (x.id === s.id ? s : x))
        : [...prev, s]
    );
    setServiceEditor(null);
  };

  const deleteService = (id: string) => {
    setServices((prev) => prev.filter((x) => x.id !== id));
    setServiceEditor(null);
  };

  /* ---- validation ---- */
  const validate = () => {
    if (images.length === 0) return 'Add at least one storefront photo.';
    if (!shopName.trim() || shopName.trim().length < 2) return 'Shop name must be at least 2 characters.';
    if (!ownerName.trim() || ownerName.trim().length < 2) return 'Owner / manager name must be at least 2 characters.';
    if (phone.replace(/\D/g, '').length < 10) return 'Enter a valid 10-digit phone number.';
    if (!otpVerified) return 'Please verify your phone number with OTP to continue.';
    if (!isEmail(email.trim())) return 'Enter a valid business email address.';
    if (!password.trim() || password.length < 6) return 'Password must be at least 6 characters.';
    if (!location) return 'Search and select your shop address from the suggestions.';
    if (!shopType) return 'Select a shop type.';
    if (activeDays.length === 0) return 'Select at least one active day.';
    if (services.length === 0) return 'Add at least one service.';
    return null;
  };

  /* ---- submit to Supabase ---- */
  const uploadImage = async (userId: string, uri: string, index: number) => {
    try {
      if (!uri) return uri;
      if (uri.startsWith('http') && !uri.startsWith('file://') && !uri.startsWith('content://')) return uri;

      const response = await fetch(uri);
      const blob = await response.blob();
      const ext = (uri.split('.').pop() || 'jpg').split('?')[0].toLowerCase();
      const contentType = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      const path = `${userId}/${Date.now()}-${index}.${ext}`;

      const { error } = await supabase.storage
        .from(IMAGE_BUCKET)
        .upload(path, blob, {
          contentType,
          upsert: true,
        });

      if (error) {
        if (__DEV__) {
          console.log('Shop image upload note:', error.message);
        }
        return uri;
      }

      const { data: { publicUrl } } = supabase.storage
        .from(IMAGE_BUCKET)
        .getPublicUrl(path);

      return publicUrl || uri;
    } catch (e: any) {
      if (__DEV__) {
        console.log('Android image conversion & upload error:', e?.message);
      }
      return uri;
    }
  };

  const handleSubmit = async () => {
    const problem = validate();
    if (problem) return Alert.alert('Almost there', problem);

    setSubmitting(true);
    try {
      let { data: { user } } = await supabase.auth.getUser();

      if (!user) {
        try {
          const { data: signInData } = await supabase.auth.signInWithPassword({
            email: email.trim().toLowerCase(),
            password,
          });
          if (signInData?.user) {
            user = signInData.user;
          }
        } catch (e) {}

        if (!user) {
          try {
            const { data: authData } = await supabase.auth.signUp({
              email: email.trim().toLowerCase(),
              password,
              options: {
                data: {
                  full_name: ownerName.trim(),
                  role: 'customer',
                  phone: phone.trim(),
                },
              },
            });
            if (authData?.user) {
              user = authData.user;
            }
          } catch (signUpErr: any) {}
        }

        if (!user) {
          try {
            const { data: retrySignIn } = await supabase.auth.signInWithPassword({
              email: email.trim().toLowerCase(),
              password,
            });
            if (retrySignIn?.user) {
              user = retrySignIn.user;
            }
          } catch (e) {}
        }
      }

      if (!user) throw new Error('Could not authenticate or create your owner account.');
      setCreatedOwnerUser(user);

      // Send 6-digit SMS OTP verification code
      await authService.sendOtp(phone.trim());

      setIsOtpVisible(true);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Shop setup error:', e);
      }
      let msg = e?.message ?? 'Please try again.';
      Alert.alert('Could not save your shop', String(msg));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSuccess = async (session: any, profile: any) => {
    setIsOtpVisible(false);
    const u = createdOwnerUser || session.user;
    if (!u) return;

    setSubmitting(true);
    try {
      try {
        await supabase.from('profiles').upsert({
          id: u.id,
          full_name: ownerName.trim(),
          email: email.trim().toLowerCase(),
          role: 'owner',
          phone: phone.trim(),
        });
      } catch {}

      // 1. upload photos
      const imageUrls: string[] = [];
      for (let i = 0; i < images.length; i++) {
        imageUrls.push(await uploadImage(u.id, images[i], i));
      }

      // 2. insert the shop
      const { data: shop, error: shopError } = await supabase
        .from('shops')
        .insert({
          owner_id: u.id,
          name: shopName.trim(),
          owner_name: ownerName.trim(),
          phone: phone.trim(),
          email: email.trim().toLowerCase(),
          address: location!.address,
          latitude: location!.latitude,
          longitude: location!.longitude,
          place_id: location!.placeId,
          type: shopType === 'mens' ? 'MEN' : shopType === 'womens' ? 'WOMEN' : 'UNISEX',
          description: description.trim() || null,
          opens_at: toDbTime(opens),
          closes_at: toDbTime(closes),
          active_days: activeDays,
          amenities,
          cover_image_url: imageUrls[0],
          image_urls: imageUrls,
        })
        .select('id')
        .single();
      if (shopError) throw shopError;

      // 3. insert the services
      const { error: serviceError } = await supabase.from('shop_services').insert(
        services.map((s, i) => ({
          shop_id: shop.id,
          name: s.name,
          duration_minutes: s.duration,
          price: s.price,
          sort_order: i,
        }))
      );
      if (serviceError) {
        await supabase.from('shops').delete().eq('id', shop.id); // roll back
        throw serviceError;
      }

      setUser({
        id: u.id,
        fullName: ownerName.trim(),
        email: email.trim(),
        role: 'owner',
        phone: phone.trim(),
      });

      Alert.alert('Shop registered', 'Your storefront is now live on BookMyStyle.');
      router.replace('/(owner)/dashboard');
    } catch (e: any) {
      Alert.alert('Could not save your shop', e?.message || 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const cover = images[0];
  const thumbs = images.slice(1);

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
        <View className="flex-row items-center justify-between px-4 py-2">
          <Pressable
            onPress={() => router.back()}
            className="h-12 w-12 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="chevron-left" size={24} color={colors.text} />
          </Pressable>

          <View className="items-center">
            <Text
              className="font-black text-[18px] tracking-tight"
              style={{ color: colors.text }}
            >
              Register Shop
            </Text>
          </View>

          <View className="w-11" />
        </View>

        <ScrollView
          ref={scrollRef}
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: 24 + extraBottom,
          }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* STOREFRONT IMAGERY */}
          <SectionTitle title="Storefront Imagery" right="Visual proof" colors={colors} />

          <View
            className="flex-row items-center rounded-2xl px-4 py-3 mb-3"
            style={{ backgroundColor: colors.card }}
          >
            <MaterialCommunityIcons name="auto-fix" size={18} color={colors.accent} />
            <Text className="ml-3 text-[13px] font-semibold" style={{ color: colors.accent }}>
              High-quality photos get 2.5× more bookings
            </Text>
          </View>

          {/* COVER */}
          {cover ? (
            <View className="rounded-[22px] overflow-hidden" style={{ height: 170 }}>
              <Image source={{ uri: cover }} className="w-full h-full" resizeMode="cover" />
              <View className="absolute inset-0 bg-black/25" />
              <Text className="absolute left-4 bottom-4 text-white font-bold text-[12px]">
                Primary Storefront
              </Text>
              <Pressable
                onPress={() => pickImages(true)}
                className="absolute right-3 bottom-3 flex-row items-center rounded-full bg-white px-4 py-2.5"
              >
                <Feather name="camera" size={15} color="#242124" />
                <Text className="ml-2 font-bold text-[12px]" style={{ color: '#242124' }}>
                  Change Cover
                </Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => pickImages(false)}
              className="rounded-[22px] items-center justify-center"
              style={{
                height: 170,
                backgroundColor: colors.card,
                borderWidth: 1.5,
                borderStyle: 'dashed',
                borderColor: colors.accent,
              }}
            >
              <View
                className="h-12 w-12 rounded-full items-center justify-center mb-2"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="camera" size={22} color={colors.accent} />
              </View>
              <Text className="font-bold text-[14px]" style={{ color: colors.text }}>
                Upload primary storefront photo
              </Text>
              <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                Up to {MAX_IMAGES} photos
              </Text>
            </Pressable>
          )}

          {/* THUMBNAILS */}
          {cover ? (
            <View className="flex-row mt-3">
              {thumbs.map((uri, i) => (
                <View
                  key={uri + i}
                  className="mr-3 rounded-2xl overflow-hidden"
                  style={{ height: 76, width: 76 }}
                >
                  <Image source={{ uri }} className="w-full h-full" resizeMode="cover" />
                  <Pressable
                    onPress={() => removeImage(i + 1)}
                    className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full items-center justify-center bg-black/60"
                    hitSlop={8}
                  >
                    <Feather name="x" size={12} color="#FFFFFF" />
                  </Pressable>
                </View>
              ))}

              {remainingSlots > 0 ? (
                <Pressable
                  onPress={() => pickImages(false)}
                  className="rounded-2xl items-center justify-center"
                  style={{
                    height: 76,
                    width: 100,
                    backgroundColor: colors.chip,
                  }}
                >
                  <MaterialCommunityIcons
                    name="camera-plus-outline"
                    size={22}
                    color={colors.accent}
                  />
                  <Text className="text-[11px] mt-1" style={{ color: colors.muted }}>
                    + Add {remainingSlots}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* STORE PROFILE */}
          <SectionTitle title="Store Profile" colors={colors} />
          <View
            className="rounded-2xl overflow-hidden"
            style={{ backgroundColor: colors.card }}
            onLayout={(e) => setProfileCardY(e.nativeEvent.layout.y)}
          >
            <Field
              icon="storefront-outline"
              label="SHOP NAME"
              value={shopName}
              onChangeText={setShopName}
              placeholder="Crown & Blade Craft Barbers"
              colors={colors}
              autoCapitalize="words"
            />
            <Field
              icon="account-outline"
              label="OWNER / MANAGER"
              value={ownerName}
              onChangeText={setOwnerName}
              placeholder="Full name"
              colors={colors}
              autoCapitalize="words"
            />
            <Field
              icon="phone-outline"
              label="PHONE"
              value={phone}
              onChangeText={(t) => {
                setPhone(t);
                setOtpVerified(false);
              }}
              placeholder="+91 98765 43210"
              colors={colors}
              keyboardType="phone-pad"
              right={
                otpVerified ? (
                  <View className="flex-row items-center pr-2">
                    <Feather name="check-circle" size={18} color="#10B981" />
                    <Text className="text-[12px] font-bold text-emerald-600 ml-1">Verified</Text>
                  </View>
                ) : (
                  <Pressable
                    onPress={async () => {
                      if (phone.replace(/\D/g, '').length < 10) {
                        return Alert.alert('Invalid phone', 'Enter a valid 10-digit mobile number first.');
                      }
                      setSendingOtp(true);
                      const { error } = await authService.sendOtp(phone.trim());
                      setSendingOtp(false);
                      if (error) {
                        Alert.alert('Could not send OTP', error);
                      } else {
                        setOtpSent(true);
                        try {
                          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                        } catch {}
                      }
                    }}
                    disabled={sendingOtp}
                    className="rounded-full px-3.5 py-1.5 mr-2"
                    style={{ backgroundColor: colors.accent }}
                  >
                    <Text className="text-white font-bold text-[11px]">
                      {sendingOtp ? 'Sending...' : otpSent ? 'Resend' : 'Send OTP'}
                    </Text>
                  </Pressable>
                )
              }
            />

            {otpSent && !otpVerified ? (
              <View className="p-4 border-t" style={{ backgroundColor: colors.soft, borderTopColor: colors.border }}>
                <Text className="text-[11px] font-bold mb-2 ml-1" style={{ color: colors.muted }}>
                  ENTER 6-DIGIT OTP CODE
                </Text>
                <View className="relative items-center mb-1">
                  <TextInput
                    ref={otpInputRef}
                    value={otpCode}
                    onChangeText={async (text) => {
                      const clean = text.replace(/[^\d]/g, '').slice(0, 6);
                      setOtpCode(clean);
                      if (clean.length === 6) {
                        setSubmitting(true);
                        const { session, error } = await authService.verifyOtp(phone.trim(), clean);
                        setSubmitting(false);
                        if (error || !session) {
                          Alert.alert('Invalid OTP', error || 'Invalid OTP code.');
                        } else {
                          setOtpVerified(true);
                          try {
                            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                          } catch {}
                        }
                      }
                    }}
                    keyboardType="number-pad"
                    maxLength={6}
                    style={{ position: 'absolute', opacity: 0, width: '100%', height: 50 }}
                  />

                  <Pressable onPress={() => otpInputRef.current?.focus()} className="flex-row gap-2 justify-center w-full">
                    {[0, 1, 2, 3, 4, 5].map((index) => {
                      const digit = otpCode[index] ?? '';
                      const focused = otpCode.length === index || (otpCode.length === 6 && index === 5);
                      return (
                        <View
                          key={index}
                          className="h-12 w-11 rounded-2xl items-center justify-center border-2"
                          style={{
                            backgroundColor: colors.card,
                            borderColor: focused ? colors.accent : colors.border,
                          }}
                        >
                          <Text className="font-black text-[20px]" style={{ color: colors.text }}>
                            {digit}
                          </Text>
                        </View>
                      );
                    })}
                  </Pressable>
                </View>
              </View>
            ) : null}
            <Field
              icon="email-outline"
              label="BUSINESS EMAIL"
              value={email}
              onChangeText={setEmail}
              placeholder="you@yourshop.com"
              colors={colors}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Field
              icon="lock-outline"
              label="OWNER PASSWORD"
              value={password}
              onChangeText={setPassword}
              placeholder="Create login password"
              colors={colors}
              isPassword={true}
            />
            <View onLayout={(e) => setPickerY(e.nativeEvent.layout.y)}>
              <AddressPicker
                value={location}
                onChange={setLocation}
                colors={colors}
                onFocus={scrollToAddress}
              />
            </View>
          </View>

          {/* ABOUT THE SHOP */}
          <SectionTitle title="About the Shop" right="Shown on your card" colors={colors} />
          <View className="rounded-2xl p-4" style={{ backgroundColor: colors.card }}>
            <TextInput
              value={description}
              onChangeText={(t) => setDescription(t.slice(0, 300))}
              placeholder="Tell clients what makes your shop special: your style, specialties, atmosphere..."
              placeholderTextColor={colors.placeholder}
              multiline
              textAlignVertical="top"
              className="text-[14px] leading-[21px] p-0"
              style={{ color: colors.text, minHeight: 84 }}
            />
            <Text className="text-[11px] text-right mt-2" style={{ color: colors.muted }}>
              {description.length}/300
            </Text>
          </View>

          {/* SHOP TYPE */}
          <SectionTitle title="Shop Type & Clientele" colors={colors} />
          <Text className="text-[13px] -mt-2 mb-3" style={{ color: colors.muted }}>
            Help locals find the ideal grooming space
          </Text>

          <View className="flex-row gap-2.5">
            {SHOP_TYPES.map((t) => {
              const selected = shopType === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setShopType(t.id)}
                  className="flex-1 items-center rounded-2xl py-4 px-2"
                  style={{
                    backgroundColor: colors.card,
                    borderWidth: 1.5,
                    borderColor: selected ? colors.accent : 'transparent',
                  }}
                >
                  {selected ? (
                    <View
                      className="absolute top-2 right-2 h-5 w-5 rounded-full items-center justify-center"
                      style={{ backgroundColor: colors.accent }}
                    >
                      <Feather name="check" size={12} color="#FFFFFF" />
                    </View>
                  ) : null}

                  <View
                    className="h-12 w-12 rounded-full items-center justify-center mb-2"
                    style={{ backgroundColor: selected ? colors.pink : colors.chip }}
                  >
                    <MaterialCommunityIcons
                      name={t.icon}
                      size={22}
                      color={selected ? colors.accent : colors.text}
                    />
                  </View>
                  <Text
                    className="font-extrabold text-[12px] text-center"
                    style={{ color: colors.text }}
                  >
                    {t.title}
                  </Text>
                  <Text
                    className="text-[10px] text-center mt-0.5"
                    style={{ color: colors.muted }}
                  >
                    {t.subtitle}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* OPERATING SCHEDULE */}
          <SectionTitle title="Operating Schedule" colors={colors} />
          <View className="flex-row gap-2.5 mb-2.5">
            {(
              [
                { key: 'opens', label: 'Opens', value: opens, icon: 'clock-outline' },
                { key: 'closes', label: 'Closes', value: closes, icon: 'clock-time-four' },
              ] as const
            ).map((item) => (
              <Pressable
                key={item.key}
                onPress={() => setTimeTarget(item.key)}
                className="flex-1 flex-row items-center rounded-2xl px-4 py-3.5"
                style={{ backgroundColor: colors.card }}
              >
                <MaterialCommunityIcons
                  name={item.icon}
                  size={22}
                  color={colors.accent}
                />
                <View className="ml-3">
                  <Text className="text-[11px]" style={{ color: colors.muted }}>
                    {item.label}
                  </Text>
                  <Text
                    className="font-extrabold text-[15px]"
                    style={{ color: colors.text }}
                  >
                    {formatTime(item.value)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>

          <View className="rounded-2xl p-4" style={{ backgroundColor: colors.card }}>
            <Text className="text-[12px] mb-3" style={{ color: colors.muted }}>
              Active Days of Week
            </Text>
            <View className="flex-row justify-between">
              {DAYS.map((d, i) => {
                const on = activeDays.includes(i);
                return (
                  <Pressable
                    key={i}
                    onPress={() => toggleDay(i)}
                    className="h-[38px] w-[38px] rounded-full items-center justify-center"
                    style={{ backgroundColor: on ? colors.dark : colors.chip }}
                  >
                    <Text
                      className="font-extrabold text-[13px]"
                      style={{ color: on ? colors.onDark : colors.muted }}
                    >
                      {d}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* AMENITIES */}
          <SectionTitle title="Shop Amenities" colors={colors} />
          <Text className="text-[13px] -mt-2 mb-3" style={{ color: colors.muted }}>
            Select what clients and team can expect
          </Text>
          <View className="flex-row flex-wrap gap-2.5">
            {AMENITIES.map((a) => {
              const on = amenities.includes(a);
              return (
                <Pressable
                  key={a}
                  onPress={() => toggleAmenity(a)}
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
                    {a}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* SERVICES */}
          <SectionTitle title="Initial Services & Pricing" colors={colors} />
          <Text className="text-[13px] -mt-2 mb-3" style={{ color: colors.muted }}>
            Add standard services offered at your shop
          </Text>

          {services.map((s, i) => (
            <View
              key={s.id}
              className="flex-row items-center rounded-2xl px-4 py-4 mb-3"
              style={{ backgroundColor: colors.card }}
            >
              <View
                className="h-11 w-11 rounded-full items-center justify-center mr-3"
                style={{ backgroundColor: colors.chip }}
              >
                <MaterialCommunityIcons
                  name={SERVICE_ICONS[i % SERVICE_ICONS.length]}
                  size={20}
                  color={colors.accent}
                />
              </View>
              <View className="flex-1 mr-2">
                <Text
                  className="font-extrabold text-[15px]"
                  style={{ color: colors.text }}
                  numberOfLines={1}
                >
                  {s.name}
                </Text>
                <Text className="text-[12px]" style={{ color: colors.muted }}>
                  {s.duration} min duration
                </Text>
              </View>
              <Text
                className="font-extrabold text-[18px] mr-3"
                style={{ color: colors.text }}
              >
                {CURRENCY}
                {Number.isInteger(s.price) ? s.price : s.price.toFixed(2)}
              </Text>
              <Pressable
                onPress={() => setServiceEditor({ service: s })}
                className="h-8 w-8 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.chip }}
              >
                <Feather name="edit-2" size={14} color={colors.text} />
              </Pressable>
            </View>
          ))}

          <Pressable
            onPress={() => setServiceEditor({ service: null })}
            className="flex-row items-center justify-center rounded-2xl py-4"
            style={{
              borderWidth: 1.5,
              borderStyle: 'dashed',
              borderColor: colors.border,
              backgroundColor: colors.soft,
            }}
          >
            <Feather name="plus-circle" size={18} color={colors.accent} />
            <Text className="ml-2 font-extrabold text-[14px]" style={{ color: colors.accent }}>
              {services.length ? 'Add Another Service' : 'Add a Service'}
            </Text>
          </Pressable>

          {/* SETTLEMENT INFO */}
          <View
            className="flex-row rounded-2xl p-4 mt-6"
            style={{ backgroundColor: colors.soft }}
          >
            <View
              className="h-9 w-9 rounded-full items-center justify-center mr-3"
              style={{ backgroundColor: colors.pink }}
            >
              <MaterialCommunityIcons
                name="cash-multiple"
                size={18}
                color={colors.accent}
              />
            </View>
            <View className="flex-1">
              <Text
                className="font-extrabold text-[14px] mb-1"
                style={{ color: colors.text }}
              >
                Direct In-Shop Settlement
              </Text>
              <Text className="text-[13px] leading-[19px]" style={{ color: colors.muted }}>
                Clients discover and book online, then pay you directly at your
                shop via cash or POS terminal. BookMyStyle charges $0 booking
                commission fees.
              </Text>
            </View>
          </View>
        </ScrollView>

        {/* STICKY FOOTER */}
        <View
          className="px-4 pt-3 pb-2"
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
            style={{
              backgroundColor: colors.accent,
              opacity: submitting ? 0.7 : 1,
            }}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text className="text-white font-extrabold text-[15px] mr-2">
                  Complete Shop Registration
                </Text>
                <Feather name="arrow-right" size={18} color="#FFFFFF" />
              </>
            )}
          </Pressable>

          <Text
            className="text-center text-[11px] mt-2.5"
            style={{ color: colors.muted }}
          >
            By continuing, you agree to BookMyStyle{' '}
            <Text className="underline" style={{ color: colors.text }}>
              Shop Partner Terms
            </Text>
          </Text>
        </View>
      </KeyboardAvoidingView>

      {/* MODALS */}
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

      {serviceEditor ? (
        <ServiceModal
          initial={serviceEditor.service}
          colors={colors}
          onClose={() => setServiceEditor(null)}
          onSave={saveService}
          onDelete={
            serviceEditor.service
              ? () => deleteService(serviceEditor.service!.id)
              : undefined
          }
        />
      ) : null}

      <OtpModal
        visible={isOtpVisible}
        phone={phone.trim()}
        onClose={() => setIsOtpVisible(false)}
        onSuccess={handleOtpSuccess}
      />
    </SafeAreaView>
  );
}