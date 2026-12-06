import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { usePortalColors } from '@/lib/portalTheme';
import { supabase } from '@/lib/supabase';

type Status = 'loading' | 'none' | 'pending' | 'rejected' | 'removed' | 'left' | 'approved';

const POLL_MS = 10000; // re-check while waiting, so approval shows up on its own

/**
 * Wrap the barber's whole portal (app/(employee)/_layout.tsx) so a pending
 * barber can't reach any tab:
 *
 *   <BarberApprovalGate>
 *     <Tabs>...</Tabs>
 *   </BarberApprovalGate>
 *
 * pending  -> one "waiting for approval" card (timer icon)
 * rejected -> "declined" card with a button to apply to another shop
 * approved -> your children (the real schedule)
 * none     -> your children (e.g. an owner previewing the employee portal)
 */
export default function BarberApprovalGate({ children }: { children: React.ReactNode }) {
  const { isDarkMode } = useTheme();
  // same colours as the rest of the barber portal (lib/portalTheme); the
  // fallbacks only fill in any key the portal theme doesn't define
  const portal = usePortalColors() as Record<string, string>;
  const fallback = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    accent: '#BD003D',
  };
  const colors = { ...fallback, ...portal };

  const [status, setStatus] = useState<Status>('loading');
  const [shopName, setShopName] = useState('your shop');
  const [refreshing, setRefreshing] = useState(false);

  const check = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setStatus('none');
      return;
    }
    const { data, error } = await supabase
      .from('barbers')
      .select('status,shops(name)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error || !data || data.length === 0) {
      setStatus('none');
      return;
    }
    const pick = (s: string) => data.find((r: any) => r.status === s) as any;
    const found = pick('approved') ?? pick('pending') ?? pick('rejected') ?? pick('removed') ?? pick('left');
    setShopName(found?.shops?.name ?? 'your shop');
    setStatus(found.status as Status);
  }, []);

  // check on mount and whenever the app comes back to the foreground
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  // timeout fallback so user never gets stuck infinitely on loading
  useEffect(() => {
    const timer = setTimeout(() => {
      if (status === 'loading') {
        setStatus('pending');
      }
    }, 2500);
    return () => clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (status !== 'pending') return;
    const t = setInterval(check, POLL_MS);
    return () => clearInterval(t);
  }, [status, check]);

  const onRefresh = async () => {
    setRefreshing(true);
    await check();
    setRefreshing(false);
  };

  if (status === 'approved' || status === 'none') return <>{children}</>;

  if (status === 'loading') {
    return (
      <SafeAreaView className="flex-1 items-center justify-center" style={{ backgroundColor: colors.background }}>
        <ActivityIndicator color={colors.accent} />
      </SafeAreaView>
    );
  }

  const pending = status === 'pending';

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        <View
          className="items-center rounded-[32px] px-7 py-12"
          style={{
            backgroundColor: colors.card,
            elevation: 2,
            shadowColor: '#000',
            shadowOpacity: 0.05,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 2 },
          }}
        >
          <View
            className="h-24 w-24 rounded-full items-center justify-center mb-6"
            style={{ backgroundColor: pending ? '#FEF3C7' : colors.pink }}
          >
            <MaterialCommunityIcons
              name={pending ? 'timer-sand' : 'close-circle-outline'}
              size={44}
              color={pending ? '#B45309' : colors.accent}
            />
          </View>

          <Text className="font-extrabold text-[22px] text-center mb-2" style={{ color: colors.text }}>
            {pending
              ? 'Waiting for approval'
              : status === 'removed'
              ? 'Removed from shop'
              : status === 'left'
              ? 'You left this shop'
              : 'Request declined'}
          </Text>
          <Text className="text-[14px] text-center leading-[21px]" style={{ color: colors.muted }}>
            {pending
              ? `${shopName} will review your request. Your schedule unlocks as soon as the owner approves you.`
              : status === 'left'
              ? `You left ${shopName}. You can rejoin from Join a Shop or apply to a different shop.`
              : status === 'removed'
              ? `${shopName} removed you from their team. You can apply to a different shop.`
              : `${shopName} declined your request. You can apply to a different shop.`}
          </Text>

          {pending ? (
            <View className="flex-row items-center mt-5">
              <ActivityIndicator size="small" color={colors.accent} />
              <Text className="text-[12px] ml-2" style={{ color: colors.muted }}>
                Checking automatically
              </Text>
            </View>
          ) : null}

          <Pressable
            onPress={() => router.push('/join-shop')}
            className="flex-row items-center rounded-full px-6 py-3.5 mt-7 active:opacity-90"
            style={{ backgroundColor: pending ? colors.soft : colors.accent }}
          >
            <Text
              className="font-extrabold text-[13px] mr-2"
              style={{ color: pending ? colors.text : '#FFFFFF' }}
            >
              {pending ? 'View or change my request' : 'Apply to another shop'}
            </Text>
            <Feather name="arrow-right" size={14} color={pending ? colors.text : '#FFFFFF'} />
          </Pressable>

          <Pressable
            onPress={async () => {
              await supabase.auth.signOut();
              router.replace('/login');
            }}
            className="mt-4 py-2"
          >
            <Text className="font-bold text-[13px] underline" style={{ color: colors.muted }}>
              Log out
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}