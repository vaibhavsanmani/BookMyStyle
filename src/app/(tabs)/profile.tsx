import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { bookingService } from '@/services/api';

/* ------------------------------------------------------------------ */
/* Config + helpers                                                    */
/* ------------------------------------------------------------------ */

const SUPPORT_ROUTE = '/help-support';
const OWNER_PORTAL_ROUTE = '/(owner)/dashboard';
const BARBER_PORTAL_ROUTE = '/(employee)/schedule';

const GENDERS = ['Male', 'Female', 'Non-binary', 'Prefer not to say'] as const;
type Gender = (typeof GENDERS)[number];
type Colors = Record<string, string>;

// phone logins are saved with a made-up "<digits>@bookmystyle.com" email; don't show that
const isRealEmail = (email?: string | null) =>
  !!email && !email.toLowerCase().endsWith('@bookmystyle.com');

const initialsOf = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase() || '?';

type PortalState = {
  ownerShop: { id: string; name: string } | null;
  barber: { id: string; status: string } | null;
};

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function ProfileScreen() {
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { user, setUser } = useAuth() as any;

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#A8A2A5',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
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
  const [stats, setStats] = useState({ upcoming: 0, completed: 0, favorites: 0 });
  const [portals, setPortals] = useState<PortalState>({ ownerShop: null, barber: null });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  /* ---- edit modal ---- */
  const [editVisible, setEditVisible] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editGender, setEditGender] = useState<Gender | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const displayName: string = user?.fullName || 'Your Name';
  const showEmail = isRealEmail(user?.email);
  const subtitle = showEmail ? user?.email : user?.phone || '';
  const appVersion = Constants.expoConfig?.version ?? null;

  /* ---- load stats + which portals this account really has ---- */
  const loadAll = useCallback(async () => {
    try {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();

      // bookings
      const { data: bookings } = await bookingService.getBookings();
      const list = Array.isArray(bookings) ? (bookings as any[]) : [];

      // favorites + portals
      let favorites = 0;
      let ownerShop: PortalState['ownerShop'] = null;
      let barber: PortalState['barber'] = null;

      if (authUser) {
        const [favRes, shopRes, barberRes, profileRes] = await Promise.all([
          supabase
            .from('favorites')
            .select('shop_id', { count: 'exact', head: true })
            .eq('user_id', authUser.id),
          supabase.from('shops').select('id,name').eq('owner_id', authUser.id).limit(1),
          supabase.from('barbers').select('id,status').eq('user_id', authUser.id).limit(1),
          supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle(),
        ]);

        favorites = favRes.count ?? 0;
        if (shopRes.data?.[0]) ownerShop = { id: String(shopRes.data[0].id), name: shopRes.data[0].name };
        if (barberRes.data?.[0])
          barber = { id: String(barberRes.data[0].id), status: barberRes.data[0].status };

        if (profileRes.data) {
          const p = profileRes.data;
          setUser({
            id: p.id,
            fullName: p.full_name || authUser.user_metadata?.full_name || 'User',
            email: p.email || authUser.email || '',
            phone: p.phone || (authUser.user_metadata as any)?.phone || '',
            role: p.role || (authUser.user_metadata as any)?.role || 'customer',
          });
        }
      }

      setStats({
        upcoming: list.filter((b) => b.status === 'upcoming').length,
        completed: list.filter((b) => b.status === 'completed').length,
        favorites,
      });
      setPortals({ ownerShop, barber });
    } catch (e) {
      if (__DEV__) {
        console.log('Profile load failed:', e);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  const onRefresh = async () => {
    setIsRefreshing(true);
    await loadAll();
    setIsRefreshing(false);
  };

  /* ---- edit personal info ---- */
  const openEdit = async () => {
    setEditName(user?.fullName ?? '');
    setEditPhone(user?.phone ?? '');
    setEditError(null);

    // pull the saved gender from the profile row
    let g: Gender | null = null;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('gender')
        .eq('id', user?.id)
        .maybeSingle();
      if (data?.gender && (GENDERS as readonly string[]).includes(data.gender)) g = data.gender as Gender;
    } catch {}
    setEditGender(g);
    setEditVisible(true);
  };

  const saveEdit = async () => {
    if (!editName.trim()) return setEditError('Please enter your name.');
    if (editPhone.replace(/\D/g, '').length < 7) return setEditError('Enter a valid phone number.');

    setSaving(true);
    setEditError(null);

    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: editName.trim(),
        phone: editPhone.trim(),
        ...(editGender ? { gender: editGender } : {}),
      })
      .eq('id', user?.id);

    setSaving(false);

    if (error) {
      setEditError(error.message);
      return;
    }

    // keep the signed-in user in sync (also saved in auth metadata)
    supabase.auth.updateUser({ data: { full_name: editName.trim() } }).catch(() => {});
    setUser?.({ ...user, fullName: editName.trim(), phone: editPhone.trim() });
    setEditVisible(false);
  };

  /* ---- log out (really signs out) ---- */
  const handleLogout = () => {
    Alert.alert('Log out?', 'You will need to log in again to book appointments.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          setLoggingOut(true);
          try {
            await supabase.auth.signOut();
          } catch (e) {
            if (__DEV__) {
              console.log('Sign out failed:', e);
            }
          }
          try {
            setUser?.(null);
          } catch {}
          setLoggingOut(false);
          router.replace('/login');
        },
      },
    ]);
  };

  /* ---- menu rows ---- */
  const menuItems: {
    icon: keyof typeof Feather.glyphMap;
    label: string;
    description: string;
    onPress: () => void;
  }[] = [
    {
      icon: 'user',
      label: 'Personal Information',
      description: 'Edit your name, phone and details',
      onPress: openEdit,
    },
    {
      icon: 'bell',
      label: 'Notifications',
      description: 'See your reminders and updates',
      onPress: () => router.push('/notifications'),
    },
    {
      icon: 'help-circle',
      label: 'Help & Support',
      description: 'Get help or contact support',
      onPress: () => router.push(SUPPORT_ROUTE as any),
    },
  ];

  const barberStatusLabel =
    portals.barber?.status === 'pending'
      ? 'Waiting for shop approval'
      : portals.barber?.status === 'rejected'
        ? 'Request declined'
        : 'View assigned schedule & analytics';

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        {/* HEADER */}
        <View className="flex-row items-center justify-between mb-5">
          <View>
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              Profile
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

        {/* IDENTITY CARD */}
        <View
          className="flex-row items-center rounded-[28px] p-5 mb-4"
          style={{ backgroundColor: colors.card, ...cardShadow }}
        >
          <View
            className="h-[72px] w-[72px] rounded-full items-center justify-center"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-black text-[26px]">{initialsOf(displayName)}</Text>
          </View>

          <View className="flex-1 ml-4">
            <Text className="font-extrabold text-[20px]" style={{ color: colors.text }} numberOfLines={1}>
              {displayName}
            </Text>
            {subtitle ? (
              <Text className="text-[13px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
            {showEmail && user?.phone ? (
              <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                {user.phone}
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={openEdit}
            className="h-10 w-10 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.soft }}
            hitSlop={6}
          >
            <Feather name="edit-2" size={16} color={colors.text} />
          </Pressable>
        </View>

        {/* STATS */}
        <View className="flex-row gap-3 mb-6">
          {(
            [
              { label: 'Upcoming', value: stats.upcoming, icon: 'calendar' },
              { label: 'Completed', value: stats.completed, icon: 'check-circle' },
              { label: 'Favorites', value: stats.favorites, icon: 'heart' },
            ] as const
          ).map((s) => (
            <View
              key={s.label}
              className="flex-1 rounded-[22px] p-4"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <View
                className="h-9 w-9 rounded-full items-center justify-center mb-3"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name={s.icon} size={16} color={colors.accent} />
              </View>
              <Text className="font-black text-[24px]" style={{ color: colors.text }}>
                {s.value}
              </Text>
              <Text className="text-[11px] font-bold tracking-wider mt-0.5" style={{ color: colors.muted }}>
                {s.label.toUpperCase()}
              </Text>
            </View>
          ))}
        </View>

        {/* ACCOUNT SETTINGS */}
        <Text className="font-extrabold text-[17px] mb-3" style={{ color: colors.text }}>
          Account Settings
        </Text>
        <View
          className="rounded-[24px] overflow-hidden mb-6"
          style={{ backgroundColor: colors.card, ...cardShadow }}
        >
          {menuItems.map((item) => (
            <Pressable
              key={item.label}
              onPress={item.onPress}
              className="flex-row items-center px-4 py-4 active:opacity-80"
              style={{ borderBottomWidth: 1, borderBottomColor: colors.border }}
            >
              <View
                className="h-11 w-11 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name={item.icon} size={18} color={colors.accent} />
              </View>
              <View className="flex-1 ml-3.5">
                <Text className="font-bold text-[14px]" style={{ color: colors.text }}>
                  {item.label}
                </Text>
                <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                  {item.description}
                </Text>
              </View>
              <Feather name="chevron-right" size={18} color={colors.muted} />
            </Pressable>
          ))}

          {/* dark mode */}
          <View className="flex-row items-center px-4 py-4">
            <View
              className="h-11 w-11 rounded-full items-center justify-center"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name={isDarkMode ? 'moon' : 'sun'} size={18} color={colors.accent} />
            </View>
            <View className="flex-1 ml-3.5">
              <Text className="font-bold text-[14px]" style={{ color: colors.text }}>
                Dark Mode
              </Text>
              <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                {isDarkMode ? 'On' : 'Off'}
              </Text>
            </View>
            <Switch
              value={isDarkMode}
              onValueChange={toggleDarkMode}
              trackColor={{ false: colors.border, true: colors.accent }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* LOGOUT */}
        <Pressable
          onPress={handleLogout}
          disabled={loggingOut}
          className="flex-row items-center justify-center rounded-full py-4 active:opacity-90"
          style={{ backgroundColor: colors.pink, opacity: loggingOut ? 0.7 : 1 }}
        >
          {loggingOut ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <>
              <Feather name="log-out" size={16} color={colors.accent} />
              <Text className="font-extrabold text-[14px] ml-2" style={{ color: colors.accent }}>
                Log Out
              </Text>
            </>
          )}
        </Pressable>

        <Text className="text-[11px] text-center mt-5" style={{ color: colors.muted }}>
          BookMyStyle{appVersion ? ` • Version ${appVersion}` : ''}
        </Text>
      </ScrollView>

      {/* EDIT PERSONAL INFO */}
      <Modal
        visible={editVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEditVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 justify-end"
        >
          <Pressable onPress={() => setEditVisible(false)} className="absolute inset-0 bg-black/50" />
          <View className="rounded-t-[32px] p-6 pb-8" style={{ backgroundColor: colors.card }}>
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
                Personal Information
              </Text>
              <Pressable
                onPress={() => setEditVisible(false)}
                className="h-9 w-9 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="x" size={18} color={colors.text} />
              </Pressable>
            </View>

            {editError ? (
              <View
                className="flex-row items-center rounded-2xl px-4 py-3 mb-4"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="alert-circle" size={15} color={colors.accent} />
                <Text className="flex-1 ml-2.5 text-[12px] font-semibold" style={{ color: colors.accent }}>
                  {editError}
                </Text>
              </View>
            ) : null}

            <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
              FULL NAME
            </Text>
            <View className="rounded-xl px-4 mb-4 justify-center" style={{ backgroundColor: colors.soft, height: 48 }}>
              <TextInput
                value={editName}
                onChangeText={setEditName}
                placeholder="Your full name"
                placeholderTextColor={colors.placeholder}
                autoCapitalize="words"
                className="text-[15px] font-semibold p-0"
                style={{ color: colors.text }}
              />
            </View>

            <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
              PHONE NUMBER
            </Text>
            <View className="rounded-xl px-4 mb-4 justify-center" style={{ backgroundColor: colors.soft, height: 48 }}>
              <TextInput
                value={editPhone}
                onChangeText={setEditPhone}
                placeholder="(555) 000-0000"
                placeholderTextColor={colors.placeholder}
                keyboardType="phone-pad"
                className="text-[15px] font-semibold p-0"
                style={{ color: colors.text }}
              />
            </View>

            {showEmail ? (
              <>
                <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
                  EMAIL (CANNOT BE CHANGED HERE)
                </Text>
                <View
                  className="rounded-xl px-4 mb-4 justify-center"
                  style={{ backgroundColor: colors.soft, height: 48, opacity: 0.7 }}
                >
                  <Text className="text-[15px] font-semibold" style={{ color: colors.muted }}>
                    {user?.email}
                  </Text>
                </View>
              </>
            ) : null}

            <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
              GENDER
            </Text>
            <View className="flex-row flex-wrap gap-2 mb-6">
              {GENDERS.map((g) => {
                const on = editGender === g;
                return (
                  <Pressable
                    key={g}
                    onPress={() => setEditGender(g)}
                    className="flex-row items-center rounded-full px-4 py-2.5"
                    style={{ backgroundColor: on ? colors.dark : colors.soft }}
                  >
                    {on ? (
                      <Feather name="check" size={13} color={colors.onDark} style={{ marginRight: 5 }} />
                    ) : null}
                    <Text
                      className="font-bold text-[13px]"
                      style={{ color: on ? colors.onDark : colors.muted }}
                    >
                      {g}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={saveEdit}
              disabled={saving}
              className="items-center rounded-full py-[18px] active:opacity-90"
              style={{ backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text className="text-white font-extrabold text-[15px]">Save Changes</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}