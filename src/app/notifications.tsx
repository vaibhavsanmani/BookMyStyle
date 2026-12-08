import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';

/* ------------------------------------------------------------------ */
/* Types + config                                                      */
/* ------------------------------------------------------------------ */

type Colors = Record<string, string>;

type NotifAction = { kind: 'primary' | 'secondary' | 'text'; label: string; icon?: string; action: string };

type Notif = {
  id: string;
  type: string;
  category: 'bookings' | 'offers' | 'reminders';
  label: string | null;
  title: string;
  body: string | null;
  location: string | null;
  meta: string | null;
  data: Record<string, any>;
  actions: NotifAction[];
  read_at: string | null;
  created_at: string;
};

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'offers', label: 'Offers' },
  { key: 'reminders', label: 'Reminders' },
] as const;
type FilterKey = (typeof FILTERS)[number]['key'];

// icon + whether the icon bubble / label use the accent colour
const TYPE_STYLE: Record<string, { icon: string; lib: 'feather' | 'mci'; accent: boolean; soft: boolean }> = {
  booking_confirmed: { icon: 'scissors', lib: 'feather', accent: true, soft: false },
  new_booking: { icon: 'calendar', lib: 'feather', accent: true, soft: false },
  live_alert: { icon: 'bell', lib: 'feather', accent: false, soft: false },
  payment_info: { icon: 'cash-multiple', lib: 'mci', accent: false, soft: true },
  offer: { icon: 'shopping-bag', lib: 'feather', accent: true, soft: false },
  booking_cancelled: { icon: 'x-circle', lib: 'feather', accent: false, soft: false },
  rating_request: { icon: 'star', lib: 'feather', accent: false, soft: true },
};
const DEFAULT_STYLE = { icon: 'bell', lib: 'feather' as const, accent: false, soft: false };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const timeAgo = (iso: string) => {
  const secs = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (secs < 60) return 'now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
};

const dayDiff = (iso: string) => {
  const a = new Date(iso);
  const b = new Date();
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((start(b) - start(a)) / 86400000);
};

const sectionOf = (iso: string) => {
  const d = dayDiff(iso);
  if (d <= 0) return 'TODAY';
  if (d === 1) return 'YESTERDAY';
  if (d <= 6) return 'EARLIER THIS WEEK';
  return 'EARLIER';
};

// "Haircut confirmed for **today at 4:30 PM**." -> bold pieces
function RichText({
  text,
  style,
  boldColor,
}: {
  text: string;
  style: any;
  boldColor: string;
}) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Text style={style}>
      {parts.map((p, i) =>
        p.startsWith('**') ? (
          <Text key={i} style={{ fontWeight: '800', color: boldColor }}>
            {p.slice(2, -2)}
          </Text>
        ) : (
          p
        )
      )}
    </Text>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export default function NotificationsScreen() {
  const { isDarkMode } = useTheme();

  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F5F2F1',
    text: isDarkMode ? '#FAFAFA' : '#1F1C1E',
    muted: isDarkMode ? '#A1A1AA' : '#6F6A6D',
    border: isDarkMode ? '#27272A' : '#EFEAEA',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    dark: isDarkMode ? '#FAFAFA' : '#18181B',
    onDark: isDarkMode ? '#18181B' : '#FFFFFF',
    accent: '#BD003D',
  };

  const cardShadow = {
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  } as const;

  const [items, setItems] = useState<Notif[]>([]);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState({ bookings: true, offers: true, reminders: true });
  const [ratingId, setRatingId] = useState<string | null>(null);
  const channelRef = useRef<any>(null);

  /* ---- load ---- */
  const load = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setItems([]);
        setError('Log in to see your notifications.');
        return;
      }
      setUserId(user.id);
      setError(null);

      const [{ data, error: err }, { data: userReviews }] = await Promise.all([
        supabase
          .from('notifications')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(150),
        supabase
          .from('reviews')
          .select('shop_id')
          .eq('user_id', user.id),
      ]);
      if (err) throw err;

      const reviewedShopIds = new Set((userReviews ?? []).map((r: any) => String(r.shop_id)));

      const normalized = (data ?? []).map((n: Notif) => {
        let rated = n.data?.rated;
        const shopId = n.data?.shop_id;
        if (!rated && shopId && reviewedShopIds.has(String(shopId))) {
          rated = 5;
        }
        return {
          ...n,
          data: { ...n.data, rated },
        };
      });

      setItems(normalized as Notif[]);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Notifications load failed:', e);
      }
      setError(e?.message ?? 'Could not load notifications.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // new notifications appear instantly
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`notifications-${userId}-${Math.random()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => load()
      )
      .subscribe();
    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, load]);

  // keep "12m ago" fresh
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, []);

  /* ---- preferences ---- */
  const openPrefs = async () => {
    setPrefsOpen(true);
    if (!userId) return;
    const { data } = await supabase
      .from('notification_preferences')
      .select('bookings, offers, reminders')
      .eq('user_id', userId)
      .maybeSingle();
    if (data) setPrefs({ bookings: data.bookings, offers: data.offers, reminders: data.reminders });
  };

  const setPref = async (key: 'bookings' | 'offers' | 'reminders', value: boolean) => {
    if (!userId) return;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    const { error: err } = await supabase
      .from('notification_preferences')
      .upsert({ user_id: userId, ...next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (err) {
      setPrefs(prefs);
      Alert.alert('Could not save', err.message);
    }
  };

  /* ---- read state ---- */
  const unreadCount = items.filter((n) => !n.read_at).length;

  const markRead = async (ids: string[]) => {
    if (ids.length === 0) return;
    setItems((prev) => prev.filter((n) => !ids.includes(n.id)));
    await supabase.rpc('mark_notifications_read', { p_ids: ids });
  };

  const markAllRead = async () => {
    if (unreadCount === 0) return;
    setItems([]);
    await supabase.rpc('mark_notifications_read', { p_ids: null });
  };

  /* ---- actions ---- */
  const runAction = (n: Notif, a: NotifAction) => {
    markRead([n.id]);
    const d = n.data ?? {};
    switch (a.action) {
      case 'open_booking':
        router.push('/(tabs)/bookings');
        break;
      case 'open_schedule':
        router.push('/(employee)/schedule' as any);
        break;
      case 'open_owner':
        router.push('/(owner)/dashboard' as any);
        break;
      case 'call':
        if (d.phone) Linking.openURL(`tel:${String(d.phone).replace(/[^\d+]/g, '')}`).catch(() => {});
        else Alert.alert('No phone number', 'This shop has not added a phone number.');
        break;
      case 'directions': {
        const dest =
          d.latitude != null && d.longitude != null
            ? `${d.latitude},${d.longitude}`
            : encodeURIComponent(`${d.shop_name ?? ''} ${d.address ?? ''}`);
        Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest}`).catch(() => {});
        break;
      }
      default:
        break;
    }
  };

  const claimOffer = (n: Notif) => {
    markRead([n.id]);
    Alert.alert('Offer code', `Use code ${n.data?.promo_code} when you book. Show it to the shop if asked.`);
  };

  const rate = async (n: Notif, stars: number) => {
    if (ratingId || !n.data?.booking_id) return;
    setRatingId(n.id);
    const { error: err } = await supabase.rpc('submit_review', {
      p_booking_id: n.data.booking_id,
      p_rating: stars,
      p_comment: null,
    });
    setRatingId(null);
    if (err) return Alert.alert('Could not save rating', err.message);
    const now = new Date().toISOString();
    setItems((prev) =>
      prev.map((x) =>
        x.id === n.id ? { ...x, read_at: x.read_at ?? now, data: { ...x.data, rated: stars } } : x
      )
    );
  };

  /* ---- filtered + grouped ---- */
  const visible = useMemo(
    () => {
      const list = filter === 'all' ? items : items.filter((n) => n.category === filter);
      return list.filter((n) => !(n.type === 'rating_request' && n.data?.rated));
    },
    [items, filter]
  );

  const sections = useMemo(() => {
    const order: string[] = [];
    const map: Record<string, Notif[]> = {};
    visible.forEach((n) => {
      const s = sectionOf(n.created_at);
      if (!map[s]) {
        map[s] = [];
        order.push(s);
      }
      map[s].push(n);
    });
    return order.map((title) => ({ title, rows: map[title] }));
  }, [visible]);

  /* ---------------------------------------------------------------- */
  /* Card                                                              */
  /* ---------------------------------------------------------------- */

  const renderCard = (n: Notif) => {
    const st = TYPE_STYLE[n.type] ?? DEFAULT_STYLE;
    const unread = !n.read_at;
    const IconCmp: any = st.lib === 'mci' ? MaterialCommunityIcons : Feather;
    const actions = Array.isArray(n.actions) ? n.actions : [];
    const primary = actions.filter((a) => a.kind === 'primary');
    const texts = actions.filter((a) => a.kind === 'text');
    const secondary = actions.filter((a) => a.kind === 'secondary');
    const rated = typeof n.data?.rated === 'number' ? n.data.rated : null;

    return (
      <Pressable
        key={n.id}
        onPress={() => markRead([n.id])}
        className="rounded-[22px] p-4 mb-3 flex-row"
        style={{ backgroundColor: st.soft ? colors.soft : colors.card, ...(st.soft ? {} : cardShadow) }}
      >
        {/* icon bubble */}
        <View className="mr-3">
          <View
            className="h-11 w-11 rounded-full items-center justify-center"
            style={{ backgroundColor: st.accent ? colors.pink : isDarkMode ? '#2E2E33' : '#ECE8E8' }}
          >
            <IconCmp name={st.icon} size={18} color={st.accent ? colors.accent : colors.muted} />
          </View>
          {unread ? (
            <View
              className="absolute rounded-full"
              style={{ top: -2, right: -2, height: 11, width: 11, backgroundColor: colors.accent, borderWidth: 2, borderColor: st.soft ? colors.soft : colors.card }}
            />
          ) : null}
        </View>

        <View className="flex-1">
          {/* label + time */}
          <View className="flex-row items-center justify-between">
            <Text
              className="text-[11px] font-bold tracking-wide flex-1 mr-2"
              style={{ color: st.accent ? colors.accent : colors.muted }}
              numberOfLines={1}
            >
              {(n.label ?? '').toUpperCase()}
            </Text>
            <Text className="text-[11px]" style={{ color: colors.muted }}>
              {timeAgo(n.created_at)}
            </Text>
          </View>

          <Text className="font-extrabold text-[15px] mt-1" style={{ color: colors.text }}>
            {n.title}
          </Text>

          {n.body ? (
            <RichText
              text={n.body}
              boldColor={colors.text}
              style={{ color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 }}
            />
          ) : null}

          {n.location ? (
            <View className="flex-row items-center mt-2">
              <Feather name="map-pin" size={12} color={colors.muted} />
              <Text className="text-[12px] ml-1.5 flex-1" style={{ color: colors.muted }} numberOfLines={1}>
                {n.location}
              </Text>
            </View>
          ) : null}

          {n.meta ? (
            <View className="flex-row items-center mt-2">
              <Feather name="calendar" size={12} color={colors.muted} />
              <Text className="text-[12px] ml-1.5 flex-1" style={{ color: colors.muted }}>
                {n.meta}
              </Text>
            </View>
          ) : null}

          {/* primary + text buttons */}
          {primary.length > 0 || texts.length > 0 ? (
            <View className="flex-row items-center justify-between mt-3">
              {primary.map((a) => (
                <Pressable
                  key={a.label}
                  onPress={() => runAction(n, a)}
                  className="flex-row items-center rounded-full px-4 py-2.5 active:opacity-90"
                  style={{ backgroundColor: colors.accent }}
                >
                  {a.icon ? <Feather name={a.icon as any} size={14} color="#FFFFFF" /> : null}
                  <Text className="text-white font-extrabold text-[12px] ml-1.5">{a.label}</Text>
                </Pressable>
              ))}
              {texts.map((a) => (
                <Pressable key={a.label} onPress={() => runAction(n, a)} hitSlop={8} className="px-3">
                  <Text className="font-bold text-[12px]" style={{ color: colors.muted }}>
                    {a.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* secondary pills */}
          {secondary.length > 0 ? (
            <View className="flex-row flex-wrap mt-3" style={{ gap: 8 }}>
              {secondary.map((a) => (
                <Pressable
                  key={a.label}
                  onPress={() => runAction(n, a)}
                  className="flex-row items-center rounded-full px-3.5 py-2.5 active:opacity-90"
                  style={{ backgroundColor: colors.soft }}
                >
                  {a.icon ? <Feather name={a.icon as any} size={13} color={colors.muted} /> : null}
                  <Text className="font-bold text-[12px] ml-1.5" style={{ color: colors.text }}>
                    {a.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* offer code */}
          {n.type === 'offer' && n.data?.promo_code ? (
            <View
              className="flex-row items-center justify-between rounded-2xl px-3.5 py-3 mt-3"
              style={{ backgroundColor: colors.soft }}
            >
              <View className="flex-row items-center">
                <MaterialCommunityIcons name="check-decagram-outline" size={18} color={colors.accent} />
                <Text className="font-bold text-[13px] ml-2" style={{ color: colors.text }}>
                  CODE: {n.data.promo_code}
                </Text>
              </View>
              <Pressable onPress={() => claimOffer(n)} hitSlop={8}>
                <Text className="font-extrabold text-[13px]" style={{ color: colors.accent }}>
                  Claim Offer
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* star rating */}
          {n.type === 'rating_request' ? (
            rated ? (
              <View className="flex-row items-center mt-3">
                {[1, 2, 3, 4, 5].map((s) => (
                  <MaterialCommunityIcons
                    key={s}
                    name={s <= rated ? 'star' : 'star-outline'}
                    size={22}
                    color={s <= rated ? '#F59E0B' : colors.muted}
                    style={{ marginRight: 4 }}
                  />
                ))}
                <Text className="text-[12px] font-bold ml-2" style={{ color: colors.muted }}>
                  Thanks for rating!
                </Text>
              </View>
            ) : (
              <View className="flex-row mt-3" style={{ gap: 8 }}>
                {[1, 2, 3, 4, 5].map((s) => (
                  <Pressable
                    key={s}
                    onPress={() => rate(n, s)}
                    disabled={ratingId === n.id}
                    className="h-10 w-10 rounded-full items-center justify-center active:opacity-80"
                    style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                  >
                    <MaterialCommunityIcons name="star-outline" size={20} color={colors.text} />
                  </Pressable>
                ))}
              </View>
            )
          ) : null}
        </View>
      </Pressable>
    );
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="flex-row items-center px-4 py-3">
        <Pressable
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/(tabs)');
          }}
          className="h-12 w-12 rounded-full items-center justify-center mr-3"
          style={{ backgroundColor: colors.card, ...cardShadow }}
        >
          <Feather name="chevron-left" size={24} color={colors.text} />
        </Pressable>
        <Text className="font-extrabold text-[20px] flex-1" style={{ color: colors.text }}>
          Notifications
        </Text>
        <Pressable onPress={markAllRead} hitSlop={8} disabled={unreadCount === 0} style={{ opacity: unreadCount === 0 ? 0.45 : 1 }}>
          <Text className="font-bold text-[13px]" style={{ color: colors.accent }}>
            Mark all as read
          </Text>
        </Pressable>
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
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 60 }}
      >
        {/* status + preferences */}
        <View className="flex-row items-center justify-between mt-1 mb-3">
          <View className="flex-row items-center">
            {unreadCount > 0 ? (
              <View className="rounded-full px-3 py-1" style={{ backgroundColor: colors.pink }}>
                <Text className="font-extrabold text-[12px]" style={{ color: colors.accent }}>
                  {unreadCount} new
                </Text>
              </View>
            ) : (
              <Text className="text-[14px]" style={{ color: colors.muted }}>
                All up to date
              </Text>
            )}
          </View>
          <Pressable onPress={openPrefs} hitSlop={8} className="flex-row items-center">
            <Feather name="sliders" size={15} color={colors.muted} />
            <Text className="font-semibold text-[13px] ml-1.5" style={{ color: colors.muted }}>
              Preferences
            </Text>
          </Pressable>
        </View>

        {/* filters */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} className="mb-4">
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                className="rounded-full px-5 py-2.5"
                style={{ backgroundColor: on ? colors.dark : colors.soft }}
              >
                <Text className="font-bold text-[13px]" style={{ color: on ? colors.onDark : colors.text }}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading ? (
          <View className="py-20 items-center">
            <ActivityIndicator color={colors.accent} />
          </View>
        ) : error ? (
          <View className="rounded-[22px] p-6 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <Feather name="bell-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load notifications
            </Text>
            <Text className="text-[12px] text-center mt-1" style={{ color: colors.muted }}>
              {error}
            </Text>
            <Pressable
              onPress={() => load(true)}
              className="rounded-full px-5 py-2.5 mt-4"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-bold text-[12px]">Try again</Text>
            </Pressable>
          </View>
        ) : sections.length === 0 ? (
          <View className="rounded-[22px] py-14 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <View className="h-12 w-12 rounded-full items-center justify-center mb-3" style={{ backgroundColor: colors.pink }}>
              <Feather name="bell" size={20} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[15px]" style={{ color: colors.text }}>
              Nothing here yet
            </Text>
            <Text className="text-[12px] mt-1 text-center px-8" style={{ color: colors.muted }}>
              Booking updates, reminders and offers will show up here.
            </Text>
          </View>
        ) : (
          sections.map((sec, si) => {
            const newInSection = sec.rows.filter((r) => !r.read_at).length;
            return (
              <View key={sec.title} className={si === 0 ? '' : 'mt-3'}>
                <View className="flex-row items-center justify-between mb-2.5">
                  <Text className="text-[13px] font-bold tracking-wide" style={{ color: colors.muted }}>
                    {sec.title}
                  </Text>
                  {newInSection > 0 ? (
                    <Text className="text-[12px]" style={{ color: colors.muted }}>
                      {newInSection} {sec.title === 'TODAY' ? 'unread' : 'new'}
                    </Text>
                  ) : null}
                </View>
                {sec.rows.map(renderCard)}
              </View>
            );
          })
        )}
      </ScrollView>

      {/* PREFERENCES */}
      <Modal visible={prefsOpen} transparent animationType="slide" onRequestClose={() => setPrefsOpen(false)}>
        <View className="flex-1 justify-end">
          <Pressable onPress={() => setPrefsOpen(false)} className="absolute inset-0 bg-black/50" />
          <View className="rounded-t-[32px] p-6 pb-10" style={{ backgroundColor: colors.card }}>
            <View className="flex-row items-center justify-between mb-2">
              <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
                Notification preferences
              </Text>
              <Pressable
                onPress={() => setPrefsOpen(false)}
                className="h-9 w-9 rounded-full items-center justify-center"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="x" size={18} color={colors.text} />
              </Pressable>
            </View>

            {(
              [
                { key: 'bookings', title: 'Bookings', sub: 'Confirmations, changes and cancellations' },
                { key: 'reminders', title: 'Reminders', sub: 'Appointment alerts and rating requests' },
                { key: 'offers', title: 'Offers', sub: 'Deals and perks from nearby shops' },
              ] as const
            ).map((p, i, arr) => (
              <View
                key={p.key}
                className="flex-row items-center justify-between py-4"
                style={{ borderBottomWidth: i === arr.length - 1 ? 0 : 1, borderBottomColor: colors.border }}
              >
                <View className="flex-1 mr-4">
                  <Text className="font-bold text-[15px]" style={{ color: colors.text }}>
                    {p.title}
                  </Text>
                  <Text className="text-[12px] mt-0.5" style={{ color: colors.muted }}>
                    {p.sub}
                  </Text>
                </View>
                <Switch
                  value={prefs[p.key]}
                  onValueChange={(v) => setPref(p.key, v)}
                  trackColor={{ true: colors.accent, false: colors.border }}
                  thumbColor="#FFFFFF"
                />
              </View>
            ))}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}