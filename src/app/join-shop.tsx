import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';

type Colors = Record<string, string>;
type Experience = '1-2' | '3-5' | '5+';
const EXPERIENCE: { id: Experience; label: string }[] = [
  { id: '1-2', label: '1–2 Years' },
  { id: '3-5', label: '3–5 Years' },
  { id: '5+', label: '5+ Years' },
];

type ShopRow = { id: string; name: string; address: string };
type Request = {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'removed' | 'left';
  shopId: string;
  shopName: string;
  shopAddress: string;
};

const STATUS_UI = {
  pending: { label: 'PENDING', bg: '#FEF3C7', fg: '#B45309', text: 'Waiting for the owner to approve you.' },
  approved: { label: 'APPROVED', bg: '#ECFDF5', fg: '#047857', text: 'You are part of this shop’s team.' },
  rejected: { label: 'DECLINED', bg: '#FEE2E2', fg: '#B91C1C', text: 'The owner declined this request.' },
  left: { label: 'LEFT', bg: '#F4F4F5', fg: '#52525B', text: 'You left this shop. You can send a new request.' },
  removed: { label: 'REMOVED', bg: '#FEE2E2', fg: '#B91C1C', text: 'The owner removed you from this shop.' },
} as const;

export default function JoinShopScreen() {
  const { isDarkMode } = useTheme();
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

  const [userId, setUserId] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [requests, setRequests] = useState<Request[]>([]);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ShopRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<ShopRow | null>(null);

  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('');
  const [phone, setPhone] = useState('');
  const [experience, setExperience] = useState<Experience | null>(null);
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  /* ---- my existing requests ---- */
  const loadRequests = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoggedIn(false);
      return;
    }
    setLoggedIn(true);
    setUserId(user.id);
    setFullName((prev) => prev || user.user_metadata?.full_name || '');
    setPhone((prev) => prev || user.user_metadata?.phone || '');

    const { data, error } = await supabase
      .from('barbers')
      .select('id,status,shop_id,shops(name,address)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error) {
      showBanner('error', error.message);
      return;
    }
    setRequests(
      (data ?? []).map((r: any) => ({
        id: String(r.id),
        status: r.status,
        shopId: String(r.shop_id),
        shopName: r.shops?.name ?? 'Shop',
        shopAddress: r.shops?.address ?? '',
      }))
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await loadRequests();
        if (active) setIsLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [loadRequests])
  );

  /* ---- live shop search ---- */
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('shops')
        .select('id,name,address')
        .ilike('name', `%${q.replace(/[%_]/g, '')}%`)
        .limit(15);
      setResults((data ?? []).map((s: any) => ({ id: String(s.id), name: s.name, address: s.address ?? '' })));
      setSearching(false);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const alreadyRequested = (shopId: string) => requests.find((r) => r.shopId === shopId);

  /* ---- send request ---- */
  const sendRequest = async () => {
    if (!selected || !userId) return;
    if (!fullName.trim()) return showBanner('error', 'Enter your full name.');
    if (!title.trim()) return showBanner('error', 'Enter your role or specialty.');

    setSending(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('barbers')
      .insert({
        shop_id: selected.id,
        user_id: userId,
        full_name: fullName.trim(),
        title: title.trim(),
        phone: phone.trim() || null,
        email: user?.email ?? null,
        experience,
        status: 'pending',
      })
      .select('id')
      .single();
    setSending(false);

    if (error) {
      showBanner(
        'error',
        error.code === '23505' ? 'You already sent a request to this shop.' : error.message
      );
      return;
    }
    setRequests((prev) => [
      {
        id: String(data.id),
        status: 'pending',
        shopId: selected.id,
        shopName: selected.name,
        shopAddress: selected.address,
      },
      ...prev,
    ]);
    showBanner('success', `Request sent to ${selected.name}.`);
    setSelected(null);
    setQuery('');
    setResults([]);
    setTitle('');
    setExperience(null);
  };

  /* ---- withdraw / leave ---- */
  const withdraw = (r: Request) => {
    Alert.alert(
      r.status === 'approved' ? `Leave ${r.shopName}?` : 'Cancel request?',
      r.status === 'approved' ? 'You will be removed from this shop’s team.' : `Your request to ${r.shopName} will be withdrawn.`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: r.status === 'approved' ? 'Leave' : 'Cancel request',
          style: 'destructive',
          onPress: async () => {
            setBusyId(r.id);
            // leaving keeps the row (the owner's history stays); cancelling a pending request deletes it
            const { data, error } =
              r.status === 'approved'
                ? await supabase
                    .from('barbers')
                    .update({ status: 'left', removed_at: new Date().toISOString() })
                    .eq('id', r.id)
                    .select('id')
                : await supabase.from('barbers').delete().eq('id', r.id).select('id');
            setBusyId(null);
            if (error || !data || data.length === 0) {
              showBanner('error', error?.message ?? 'Could not update this request.');
              return;
            }
            setRequests((prev) =>
              r.status === 'approved'
                ? prev.map((x) => (x.id === r.id ? { ...x, status: 'left' } : x))
                : prev.filter((x) => x.id !== r.id)
            );
          },
        },
      ]
    );
  };

  const requestAgain = async (r: Request) => {
    setBusyId(r.id);
    const { data, error } = await supabase
      .from('barbers')
      .update({ status: 'pending', removed_at: null })
      .eq('id', r.id)
      .select('id');
    setBusyId(null);
    if (error || !data || data.length === 0) {
      showBanner('error', error?.message ?? 'Could not send the request.');
      return;
    }
    setRequests((prev) => prev.map((x) => (x.id === r.id ? { ...x, status: 'pending' } : x)));
    showBanner('success', `Request sent to ${r.shopName}.`);
  };

  const input = (v: string, set: (s: string) => void, placeholder: string, extra: object = {}) => (
    <View className="rounded-xl px-4 mb-4 justify-center" style={{ backgroundColor: colors.soft, height: 48 }}>
      <TextInput
        value={v}
        onChangeText={set}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        className="text-[15px] font-semibold p-0"
        style={{ color: colors.text }}
        {...extra}
      />
    </View>
  );
  const label = (t: string) => (
    <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
      {t}
    </Text>
  );

  if (!isLoading && !loggedIn) {
    return (
      <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
        <View className="flex-1 items-center justify-center px-8">
          <Text className="font-extrabold text-[20px] mb-4 text-center" style={{ color: colors.text }}>
            Log in to join a shop
          </Text>
          <Pressable
            onPress={() => router.push('/login')}
            className="rounded-full px-7 py-4 active:opacity-90"
            style={{ backgroundColor: colors.accent }}
          >
            <Text className="text-white font-extrabold text-[14px]">Log In</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View className="px-4 pt-3 pb-3">
          <View className="flex-row items-center">
            <Pressable
              onPress={() => router.back()}
              className="h-11 w-11 rounded-full items-center justify-center mr-3"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <Feather name="arrow-left" size={20} color={colors.text} />
            </Pressable>
            <View>
              <Text className="text-[11px] font-extrabold tracking-wider" style={{ color: colors.accent }}>
                BARBER PROFILE
              </Text>
              <Text className="font-extrabold text-[24px]" style={{ color: colors.text }}>
                Join a Shop
              </Text>
            </View>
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
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {isLoading ? (
            <View className="py-20 items-center">
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : (
            <>
              {/* MY REQUESTS */}
              {requests.length > 0 ? (
                <>
                  <Text className="text-[11px] font-bold tracking-wider mb-3" style={{ color: colors.muted }}>
                    MY REQUESTS
                  </Text>
                  {requests.map((r) => {
                    const ui = STATUS_UI[r.status];
                    return (
                      <View
                        key={r.id}
                        className="rounded-[24px] p-4 mb-3"
                        style={{ backgroundColor: colors.card, ...cardShadow }}
                      >
                        <View className="flex-row items-center justify-between">
                          <View className="flex-1 mr-3">
                            <Text className="font-extrabold text-[15px]" style={{ color: colors.text }} numberOfLines={1}>
                              {r.shopName}
                            </Text>
                            <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }} numberOfLines={1}>
                              {r.shopAddress}
                            </Text>
                          </View>
                          <View className="rounded-full px-3 py-1.5" style={{ backgroundColor: ui.bg }}>
                            <Text className="font-extrabold text-[9px] tracking-wider" style={{ color: ui.fg }}>
                              {ui.label}
                            </Text>
                          </View>
                        </View>
                        <Text className="text-[12px] mt-2" style={{ color: colors.muted }}>
                          {ui.text}
                        </Text>
                        <Pressable
                          onPress={() =>
                            r.status === 'approved' || r.status === 'pending' ? withdraw(r) : requestAgain(r)
                          }
                          disabled={busyId === r.id}
                          className="self-start rounded-full px-4 py-2 mt-3"
                          style={{ backgroundColor: colors.soft, opacity: busyId === r.id ? 0.6 : 1 }}
                        >
                          <Text className="font-bold text-[12px]" style={{ color: colors.text }}>
                            {r.status === 'approved' ? 'Leave shop' : r.status === 'pending' ? 'Cancel request' : 'Request again'}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </>
              ) : null}

              {/* FIND A SHOP */}
              <Text className="text-[11px] font-bold tracking-wider mb-3 mt-3" style={{ color: colors.muted }}>
                FIND YOUR SHOP
              </Text>
              <View className="rounded-[28px] p-5" style={{ backgroundColor: colors.card, ...cardShadow }}>
                {selected ? (
                  <>
                    <View className="flex-row items-center rounded-2xl p-3.5 mb-4" style={{ backgroundColor: colors.pink }}>
                      <MaterialCommunityIcons name="storefront-outline" size={22} color={colors.accent} />
                      <View className="flex-1 ml-3">
                        <Text className="font-extrabold text-[14px]" style={{ color: colors.text }} numberOfLines={1}>
                          {selected.name}
                        </Text>
                        <Text className="text-[12px]" style={{ color: colors.muted }} numberOfLines={1}>
                          {selected.address}
                        </Text>
                      </View>
                      <Pressable onPress={() => setSelected(null)} hitSlop={10}>
                        <Feather name="x" size={18} color={colors.accent} />
                      </Pressable>
                    </View>

                    {label('YOUR FULL NAME')}
                    {input(fullName, setFullName, 'e.g. Rahul Verma', { autoCapitalize: 'words' })}
                    {label('ROLE / SPECIALTY')}
                    {input(title, setTitle, 'e.g. Master Fade Specialist', { autoCapitalize: 'words' })}
                    {label('PHONE (OPTIONAL)')}
                    {input(phone, setPhone, '+91 98765 43210', { keyboardType: 'phone-pad' })}

                    {label('EXPERIENCE')}
                    <View className="flex-row gap-2.5 mb-5">
                      {EXPERIENCE.map((e) => {
                        const on = experience === e.id;
                        return (
                          <Pressable
                            key={e.id}
                            onPress={() => setExperience(on ? null : e.id)}
                            className="flex-1 flex-row items-center justify-center rounded-xl py-3.5"
                            style={{ backgroundColor: on ? colors.dark : colors.soft }}
                          >
                            {on ? <Feather name="check" size={13} color={colors.onDark} style={{ marginRight: 4 }} /> : null}
                            <Text className="font-bold text-[12px]" style={{ color: on ? colors.onDark : colors.muted }}>
                              {e.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Pressable
                      onPress={sendRequest}
                      disabled={sending}
                      className="flex-row items-center justify-center rounded-full py-[18px] active:opacity-90"
                      style={{ backgroundColor: colors.accent, opacity: sending ? 0.7 : 1 }}
                    >
                      {sending ? (
                        <ActivityIndicator color="#FFFFFF" />
                      ) : (
                        <>
                          <Text className="text-white font-extrabold text-[15px] mr-2">Send Request to Owner</Text>
                          <Feather name="send" size={16} color="#FFFFFF" />
                        </>
                      )}
                    </Pressable>
                  </>
                ) : (
                  <>
                    <View className="flex-row items-center rounded-xl px-4" style={{ backgroundColor: colors.soft, height: 48 }}>
                      <Feather name="search" size={16} color={colors.muted} />
                      <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search shop name"
                        placeholderTextColor={colors.placeholder}
                        className="flex-1 ml-3 text-[15px] font-semibold p-0"
                        style={{ color: colors.text }}
                      />
                      {searching ? <ActivityIndicator size="small" color={colors.accent} /> : null}
                    </View>

                    {results.map((s) => {
                      const existing = alreadyRequested(s.id);
                      return (
                        <Pressable
                          key={s.id}
                          disabled={!!existing}
                          onPress={() => setSelected(s)}
                          className="flex-row items-center py-3.5"
                          style={{ borderBottomWidth: 1, borderBottomColor: colors.border, opacity: existing ? 0.5 : 1 }}
                        >
                          <View className="h-10 w-10 rounded-full items-center justify-center mr-3" style={{ backgroundColor: colors.pink }}>
                            <MaterialCommunityIcons name="storefront-outline" size={19} color={colors.accent} />
                          </View>
                          <View className="flex-1">
                            <Text className="font-extrabold text-[14px]" style={{ color: colors.text }} numberOfLines={1}>
                              {s.name}
                            </Text>
                            <Text className="text-[12px]" style={{ color: colors.muted }} numberOfLines={1}>
                              {existing ? `Request ${existing.status}` : s.address}
                            </Text>
                          </View>
                          {!existing ? <Feather name="chevron-right" size={18} color={colors.muted} /> : null}
                        </Pressable>
                      );
                    })}
                    {query.trim().length >= 2 && !searching && results.length === 0 ? (
                      <Text className="text-[13px] text-center mt-5" style={{ color: colors.muted }}>
                        No shops found for “{query.trim()}”.
                      </Text>
                    ) : null}
                    {query.trim().length < 2 ? (
                      <Text className="text-[12px] mt-3" style={{ color: colors.muted }}>
                        Type at least 2 letters of your shop’s name.
                      </Text>
                    ) : null}
                  </>
                )}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}