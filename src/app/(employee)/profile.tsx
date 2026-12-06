import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { uploadImageToSupabase } from '@/services/storage';
import { cardShadow, usePortalColors } from '@/lib/portalTheme';

/* ------------------------------------------------------------------ */
/* Types + helpers                                                     */
/* ------------------------------------------------------------------ */

// Helper table name
const BARBER_TABLE = 'barbers';

type StaffProfile = {
  id: string;
  full_name: string | null;
  name: string | null;
  title: string | null;
  role: string | null;
  is_active?: boolean | null; // undefined = column not in the table
  avatar_url: string | null;
  photo_url: string | null;
  status: string | null;
  shop: {
    name: string;
    address: string;
    opens_at: string | null; // "09:00:00"
    closes_at: string | null;
  } | null;
};

// "19:00:00" -> "07:00 PM"
const formatDbTime = (t: string | null) => {
  if (!t) return '--:--';
  const [hh, mm] = t.split(':').map(Number);
  const p = hh >= 12 ? 'PM' : 'AM';
  const h = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${p}`;
};

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || 'B';

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function EmployeeProfileScreen() {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { user } = useAuth();
  const colors = usePortalColors();

  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [togglingDuty, setTogglingDuty] = useState(false);

  const barberName = staff?.full_name || staff?.name || user?.fullName || 'Barber';

  /* ---- load profile ---- */
  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    try {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();
      if (!authUser) return;

      // 1. the barber's own row (no joins, so a missing FK / column can't break it)
      const barberRes = await supabase
        .from(BARBER_TABLE)
        .select('id, shop_id, full_name, name, title, role, avatar_url, photo_url, status')
        .eq('user_id', authUser.id)
        .maybeSingle();
      if (barberRes.error) throw barberRes.error;
      const row: any = barberRes.data;

      if (row) {
        let targetShopId = row.shop_id;
        if (!targetShopId) {
          const { data: firstShop } = await supabase.from('shops').select('id').limit(1).maybeSingle();
          if (firstShop) {
            targetShopId = firstShop.id;
            await supabase.from(BARBER_TABLE).update({ shop_id: targetShopId, status: 'approved' }).eq('id', row.id);
          }
        }

        const shopRes = targetShopId
          ? await supabase
              .from('shops')
              .select('name, address, opens_at, closes_at')
              .eq('id', targetShopId)
              .maybeSingle()
          : { data: null };

        let avatarToUse = row.avatar_url || row.photo_url || null;
        try {
          const cached = await AsyncStorage.getItem(`@barber_avatar_${row.id}`);
          if (!avatarToUse && cached) {
            avatarToUse = cached;
          }
        } catch {}

        // 3. optional on/off duty flag (ignored if the column doesn't exist yet)
        const dutyRes = await supabase.from(BARBER_TABLE).select('is_active').eq('id', row.id).maybeSingle();
        const is_active = dutyRes.error ? undefined : ((dutyRes.data as any)?.is_active ?? true);

        setStaff({ ...row, avatar_url: avatarToUse, photo_url: avatarToUse, shop: (shopRes.data as any) ?? null, is_active } as StaffProfile);
      } else {
        setStaff(null);
      }

      const ownerRes = await supabase
        .from('shops')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', authUser.id);
      setIsOwner((ownerRes.count ?? 0) > 0);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Error loading profile:', e);
      }
      Alert.alert('Could not load profile', e?.message ?? 'Pull down to retry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /* ---- avatar ---- */
  const pickBarberAvatar = async () => {
    if (!staff) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled) return;

    const localUri = result.assets[0].uri;
    setUploading(true);

    try {
      const uploadedUrl = await uploadImageToSupabase(localUri, 'barber-avatar');
      const finalPhoto = uploadedUrl || localUri;

      try {
        await AsyncStorage.setItem(`@barber_avatar_${staff.id}`, finalPhoto);
        if (user?.id) {
          await AsyncStorage.setItem(`@barber_avatar_${user.id}`, finalPhoto);
        }
      } catch {}

      const { error } = await supabase
        .from(BARBER_TABLE)
        .update({ avatar_url: finalPhoto, photo_url: finalPhoto })
        .eq('id', staff.id);

      if (error) {
        if (__DEV__) {
          console.log('DB avatar update note:', error.message);
        }
      }

      setStaff({ ...staff, avatar_url: finalPhoto, photo_url: finalPhoto });
      Alert.alert('Success', 'Profile photo updated successfully!');
    } catch (e: any) {
      if (__DEV__) {
        console.log('Error setting avatar:', e?.message);
      }
      try {
        await AsyncStorage.setItem(`@barber_avatar_${staff.id}`, localUri);
        if (user?.id) {
          await AsyncStorage.setItem(`@barber_avatar_${user.id}`, localUri);
        }
      } catch {}
      setStaff({ ...staff, avatar_url: localUri, photo_url: localUri });
      Alert.alert('Photo Updated', 'Your profile photo has been updated locally.');
    } finally {
      setUploading(false);
    }
  };

  /* ---- on duty toggle ---- */
  const toggleDuty = async () => {
    if (!staff || togglingDuty) return;
    const next = !(staff.is_active ?? true);
    setStaff({ ...staff, is_active: next }); // optimistic
    setTogglingDuty(true);

    const { error } = await supabase.from(BARBER_TABLE).update({ is_active: next }).eq('id', staff.id);
    if (error) {
      setStaff({ ...staff, is_active: !next }); // revert
      Alert.alert('Could not update status', error.message);
    }
    setTogglingDuty(false);
  };

  /* ---- logout ---- */
  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace('/login');
  };

  const isActive = staff?.is_active ?? true;
  const avatarUrl = staff?.avatar_url || staff?.photo_url || null;
  const roleLine = `${staff?.title || staff?.role || 'Barber'} • ${staff?.shop?.name ?? 'No shop assigned'}`;
  const workingHours = staff?.shop
    ? `${formatDbTime(staff.shop.opens_at)} - ${formatDbTime(staff.shop.closes_at)}`
    : '--';

  if (loading) {
    return (
      <SafeAreaView
        className="flex-1 items-center justify-center"
        edges={['top']}
        style={{ backgroundColor: colors.background }}
      >
        <ActivityIndicator color={colors.accent} />
      </SafeAreaView>
    );
  }

  /* ---- small reusable row ---- */
  const InfoRow = ({
    icon,
    label,
    value,
    last,
  }: {
    icon: keyof typeof Feather.glyphMap;
    label: string;
    value: string;
    last?: boolean;
  }) => (
    <View
      className="flex-row items-center justify-between py-3.5"
      style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border }}
    >
      <View className="flex-row items-center">
        <Feather name={icon} size={15} color={colors.muted} />
        <Text className="text-[13px] ml-2.5" style={{ color: colors.muted }}>
          {label}
        </Text>
      </View>
      <Text
        className="font-bold text-[13px] flex-1 text-right ml-4"
        style={{ color: colors.text }}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  );

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 mr-3">
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              Staff Account
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 60 }}
      >
        {/* PROFILE CARD */}
        <View className="rounded-[32px] p-6 mb-4 items-center overflow-hidden" style={{ backgroundColor: colors.accent }}>
          <View
            className="absolute rounded-full"
            style={{
              right: -30,
              bottom: -40,
              width: 170,
              height: 170,
              backgroundColor: 'rgba(255,255,255,0.1)',
            }}
          />

          <View
            className="h-24 w-24 rounded-full overflow-hidden items-center justify-center mb-3"
            style={{ backgroundColor: colors.pink, borderWidth: 4, borderColor: 'rgba(255,255,255,0.9)' }}
          >
            {avatarUrl ? (
              <Image source={{ uri: avatarUrl }} className="w-full h-full" resizeMode="cover" />
            ) : (
              <Text className="font-black text-[30px]" style={{ color: colors.accent }}>
                {initials(barberName)}
              </Text>
            )}
            {uploading ? (
              <View className="absolute inset-0 bg-black/40 items-center justify-center">
                <ActivityIndicator color="#FFFFFF" />
              </View>
            ) : null}
          </View>

          <Text className="text-white font-black text-[22px]">{barberName}</Text>
          <Text className="text-[13px] font-semibold mt-0.5" style={{ color: 'rgba(255,255,255,0.8)' }}>
            {roleLine}
          </Text>

          <View className="flex-row items-center gap-2 mt-4">
            <Pressable
              onPress={pickBarberAvatar}
              disabled={uploading || !staff}
              className="flex-row items-center rounded-full px-4 py-2.5 active:opacity-90"
              style={{ backgroundColor: '#FFFFFF', opacity: uploading || !staff ? 0.6 : 1 }}
            >
              <Feather name="camera" size={14} color={colors.accent} />
              <Text className="font-extrabold text-[12px] ml-2" style={{ color: colors.accent }}>
                {uploading ? 'Uploading...' : 'Change photo'}
              </Text>
            </Pressable>

            {staff?.is_active !== undefined ? (
            <Pressable
              onPress={toggleDuty}
              disabled={!staff}
              className="flex-row items-center rounded-full px-4 py-2.5 active:opacity-90"
              style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}
            >
              <View
                className="h-2 w-2 rounded-full mr-2"
                style={{ backgroundColor: isActive ? '#34D399' : 'rgba(255,255,255,0.5)' }}
              />
              <Text className="text-white font-extrabold text-[12px]">
                {isActive ? 'On duty' : 'Off duty'}
              </Text>
            </Pressable>
            ) : null}
          </View>
        </View>

        {/* SHIFT & SCHEDULE */}
        <View className="rounded-[28px] p-5 mb-4" style={{ backgroundColor: colors.card, ...cardShadow }}>
          <View className="flex-row items-center mb-2">
            <View
              className="h-9 w-9 rounded-xl items-center justify-center mr-3"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="clock" size={16} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[16px]" style={{ color: colors.text }}>
              Shift & Schedule
            </Text>
          </View>

          <View className="mt-1" style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
            <InfoRow icon="watch" label="Working hours" value={workingHours} />
            <InfoRow icon="map-pin" label="Shop location" value={staff?.shop?.address ?? 'Not assigned yet'} last />
          </View>
        </View>

        {/* DARK MODE */}
        <View
          className="flex-row items-center justify-between rounded-[28px] p-5 mb-4"
          style={{ backgroundColor: colors.card, ...cardShadow }}
        >
          <View className="flex-row items-center flex-1 mr-3">
            <View
              className="h-11 w-11 rounded-full items-center justify-center mr-3"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name={isDarkMode ? 'moon' : 'sun'} size={18} color={colors.accent} />
            </View>
            <View className="flex-1">
              <Text className="font-extrabold text-[15px]" style={{ color: colors.text }}>
                Dark Mode
              </Text>
              <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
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
          <Text className="font-extrabold text-[14px] ml-2" style={{ color: colors.accent }}>
            Log Out
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}