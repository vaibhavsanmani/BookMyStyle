import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Text,
  View,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  LayoutAnimation,
  Platform,
  UIManager,
  Keyboard,
  KeyboardAvoidingView,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import { supabase } from '@/lib/supabase';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Colors = Record<string, string>;
const DEFAULT_CATEGORY = 'General';

export default function OwnerServicesScreen() {
  const { isDarkMode } = useTheme();

  /* ---- same palette + card shadow as the Barbers & Staff screen ---- */
  const colors: Colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F3EFEF',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#A8A2A5',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    track: isDarkMode ? '#27272A' : '#EDEAEA',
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

  type Service = {
    id: string;
    name: string;
    category: string;
    duration: number; // minutes
    price: number;
  };

  const fmtDuration = (m: number) => `${m} mins`;
  const fmtPrice = (n: number) => `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;

  const [shopId, setShopId] = useState<string | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [loggedIn, setLoggedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  const [selectedTab, setSelectedTab] = useState<string>('All');
  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<string>('');
  const [newDuration, setNewDuration] = useState('');
  const [newPrice, setNewPrice] = useState('');

  /* ---- load THIS owner's shop and its services ---- */
  const loadServices = useCallback(async () => {
    setLoadError(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoggedIn(false);
        setServices([]);
        return;
      }
      setLoggedIn(true);

      const { data: shopRows, error: shopError } = await supabase
        .from('shops')
        .select('id')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: true })
        .limit(1);
      if (shopError) throw shopError;

      const myShopId = shopRows?.[0] ? String(shopRows[0].id) : null;
      setShopId(myShopId);
      if (!myShopId) {
        setServices([]);
        return;
      }

      const { data, error } = await supabase
        .from('shop_services')
        .select('id,name,category,duration_minutes,price,sort_order')
        .eq('shop_id', myShopId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;

      setServices(
        (data ?? []).map((s: any) => ({
          id: String(s.id),
          name: s.name,
          category: (s.category ?? '').trim() || DEFAULT_CATEGORY,
          duration: Number(s.duration_minutes) || 30,
          price: Number(s.price) || 0,
        }))
      );
    } catch (e: any) {
      if (__DEV__) {
        console.log('Services load failed:', e);
      }
      setLoadError(e?.message ?? 'Could not load your services.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        await loadServices();
        if (active) setIsLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [loadServices])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadServices();
    setRefreshing(false);
  };

  const handleTabChange = (tab: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSelectedTab(tab);
  };

  const handleOpenAddModal = () => {
    setEditingServiceId(null);
    setNewName('');
    setNewCategory(selectedTab === 'All' ? '' : selectedTab);
    setNewDuration('');
    setNewPrice('');
    setFormError(null);
    setIsAddModalVisible(true);
  };

  const handleOpenEditModal = (service: Service) => {
    setEditingServiceId(service.id);
    setNewName(service.name);
    setNewCategory(service.category);
    setNewDuration(String(service.duration));
    setNewPrice(String(service.price));
    setFormError(null);
    setIsAddModalVisible(true);
  };

  const handleSaveService = async () => {
    Keyboard.dismiss();
    if (!shopId) return;

    const minutes = parseInt(newDuration.replace(/\D/g, ''), 10);
    const price = parseFloat(newPrice.replace(/[^\d.]/g, ''));
    const category = newCategory.trim().slice(0, 24) || DEFAULT_CATEGORY;
    if (!newName.trim()) return setFormError('Enter a service name.');
    if (!minutes || minutes <= 0) return setFormError('Enter the duration in minutes.');
    if (isNaN(price) || price < 0) return setFormError('Enter a valid price.');

    setSaving(true);
    setFormError(null);
    try {
      if (editingServiceId) {
        const { data, error } = await supabase
          .from('shop_services')
          .update({
            name: newName.trim(),
            category,
            duration_minutes: minutes,
            price,
          })
          .eq('id', editingServiceId)
          .select('id');
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('You do not have permission to edit this service.');

        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setServices((prev) =>
          prev.map((s) =>
            s.id === editingServiceId
              ? { ...s, name: newName.trim(), category, duration: minutes, price }
              : s
          )
        );
        showBanner('success', 'Service updated.');
      } else {
        const { data, error } = await supabase
          .from('shop_services')
          .insert({
            shop_id: shopId,
            name: newName.trim(),
            category,
            duration_minutes: minutes,
            price,
            sort_order: services.length,
          })
          .select('id')
          .single();
        if (error) throw error;

        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setServices((prev) => [
          ...prev,
          { id: String(data.id), name: newName.trim(), category, duration: minutes, price },
        ]);
        showBanner('success', `${newName.trim()} added.`);
      }
      setEditingServiceId(null);
      setIsAddModalVisible(false);
    } catch (e: any) {
      if (__DEV__) {
        console.log('Save service failed:', e);
      }
      setFormError(e?.message ?? 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteService = (service: Service) => {
    Alert.alert(`Delete ${service.name}?`, 'Clients will no longer be able to book this service.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const { data, error } = await supabase
            .from('shop_services')
            .delete()
            .eq('id', service.id)
            .select('id');
          if (error || !data || data.length === 0) {
            showBanner('error', error?.message ?? 'Could not delete this service.');
            return;
          }
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setServices((prev) => prev.filter((s) => s.id !== service.id));
          showBanner('success', `${service.name} deleted.`);
        },
      },
    ]);
  };

  // tabs come from the owner's own categories
  const categories = Array.from(new Set(services.map((s) => s.category))).sort((a, b) =>
    a.localeCompare(b)
  );
  const activeTab = selectedTab === 'All' || categories.includes(selectedTab) ? selectedTab : 'All';
  const filteredServices = services.filter(
    (s) => activeTab === 'All' || s.category === activeTab
  );

  const closeModal = () => {
    setFormError(null);
    Keyboard.dismiss();
    setIsAddModalVisible(false);
  };

  return (
    <SafeAreaView className="flex-1" edges={['top']} style={{ backgroundColor: colors.background }}>
      {/* HEADER */}
      <View className="px-4 pt-3 pb-3">
        <View className="flex-row items-center justify-between mb-4">
          <View className="flex-1 mr-3">
            <Text className="font-extrabold text-[26px]" style={{ color: colors.text }}>
              Services & Pricing
            </Text>
          </View>

          <Pressable
            onPress={handleOpenAddModal}
            className="h-12 w-12 rounded-full items-center justify-center active:opacity-90"
            style={{
              backgroundColor: colors.accent,
              elevation: 4,
              shadowColor: colors.accent,
              shadowOpacity: 0.3,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 4 },
            }}
          >
            <Feather name="plus" size={22} color="#FFFFFF" />
          </Pressable>
        </View>

        {/* CATEGORY TABS (built from the shop's own categories) */}
        {categories.length > 0 ? (
          <View className="rounded-full p-1.5" style={{ backgroundColor: colors.track }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ flexGrow: 1 }}
            >
              {['All', ...categories].map((tab) => {
                const on = activeTab === tab;
                return (
                  <Pressable
                    key={tab}
                    onPress={() => handleTabChange(tab)}
                    className="items-center justify-center rounded-full py-2.5 px-4"
                    style={[
                      { flexGrow: 1 },
                      on ? { backgroundColor: colors.card, ...cardShadow } : undefined,
                    ]}
                  >
                    <Text
                      className="font-bold text-[12px]"
                      style={{ color: on ? colors.text : colors.muted }}
                      numberOfLines={1}
                    >
                      {tab}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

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
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 60 }}
        showsVerticalScrollIndicator={false}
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
              Loading your services...
            </Text>
          </View>
        ) : loadError ? (
          <View className="rounded-2xl p-5 items-center" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <Feather name="wifi-off" size={26} color={colors.accent} />
            <Text className="font-extrabold text-[15px] mt-3" style={{ color: colors.text }}>
              Could not load services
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
        ) : !loggedIn || !shopId ? (
          <View className="items-center rounded-[28px] px-8 py-14" style={{ backgroundColor: colors.card, ...cardShadow }}>
            <View
              className="h-16 w-16 rounded-full items-center justify-center mb-4"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name={loggedIn ? 'shopping-bag' : 'lock'} size={26} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
              {loggedIn ? 'No shop registered yet' : 'Log in to manage services'}
            </Text>
            <Pressable
              onPress={() => router.push(loggedIn ? '/shop-setup' : '/login')}
              className="rounded-full px-6 py-3.5 mt-4 active:opacity-90"
              style={{ backgroundColor: colors.accent }}
            >
              <Text className="text-white font-extrabold text-[13px]">
                {loggedIn ? 'Register My Shop' : 'Log In'}
              </Text>
            </Pressable>
          </View>
        ) : (
          <>
        <Text className="text-[11px] font-bold tracking-wider mb-3" style={{ color: colors.muted }}>
          {activeTab === 'All' ? 'ALL SERVICES' : activeTab.toUpperCase()} ({filteredServices.length})
        </Text>

        {filteredServices.length === 0 ? (
          <View
            className="items-center rounded-[28px] px-8 py-14"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <View
              className="h-16 w-16 rounded-full items-center justify-center mb-4"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="scissors" size={26} color={colors.accent} />
            </View>
            <Text className="font-extrabold text-[17px] mb-1" style={{ color: colors.text }}>
              No services here yet
            </Text>
            <Text className="text-[13px] text-center leading-[19px]" style={{ color: colors.muted }}>
              Tap the + button to add a service and set its price.
            </Text>
          </View>
        ) : (
          filteredServices.map((service) => (
            <View
              key={service.id}
              className="rounded-[28px] p-5 mb-4 flex-row items-center justify-between"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <View className="flex-row items-center flex-1 mr-3">
                <View
                  className="h-12 w-12 rounded-full items-center justify-center mr-3.5"
                  style={{ backgroundColor: colors.pink }}
                >
                  <Feather name="scissors" size={19} color={colors.accent} />
                </View>
                <View className="flex-1">
                  <Text
                    className="font-extrabold text-[16px]"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                  >
                    {service.name}
                  </Text>
                  <View className="flex-row items-center mt-1.5">
                    <View
                      className="rounded-full px-2.5 py-1 mr-2"
                      style={{ backgroundColor: colors.pink }}
                    >
                      <Text
                        className="font-extrabold text-[9px] tracking-wider"
                        style={{ color: colors.accent }}
                      >
                        {String(service.category).toUpperCase()}
                      </Text>
                    </View>
                    <Text className="text-[12px]" style={{ color: colors.muted }}>
                      {fmtDuration(service.duration)}
                    </Text>
                  </View>
                </View>
              </View>

              <View className="items-end">
                <Text className="font-black text-[18px] mb-2.5" style={{ color: colors.accent }}>
                  {fmtPrice(service.price)}
                </Text>
                <View className="flex-row items-center gap-2">
                  <Pressable
                    onPress={() => handleOpenEditModal(service)}
                    className="h-10 w-10 rounded-full items-center justify-center"
                    style={{ backgroundColor: colors.soft }}
                  >
                    <Feather name="edit-2" size={15} color={colors.text} />
                  </Pressable>
                  <Pressable
                    onPress={() => handleDeleteService(service)}
                    className="h-10 w-10 rounded-full items-center justify-center"
                    style={{ backgroundColor: colors.pink }}
                  >
                    <Feather name="trash-2" size={15} color={colors.accent} />
                  </Pressable>
                </View>
              </View>
            </View>
          ))
        )}
          </>
        )}
      </ScrollView>

      {/* ADD / EDIT SERVICE MODAL (tap outside to dismiss the keyboard) */}
      <Modal
        visible={isAddModalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
      >
        <Pressable onPress={Keyboard.dismiss} className="flex-1 bg-black/50 justify-end">
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
            <Pressable
              onPress={(e) => e.stopPropagation()}
              className="rounded-t-[32px] p-6 pb-8"
              style={{ backgroundColor: colors.card }}
            >
              <View className="flex-row items-center justify-between mb-5">
                <Text className="font-extrabold text-[19px]" style={{ color: colors.text }}>
                  {editingServiceId ? 'Edit Service & Pricing' : 'Add New Service'}
                </Text>
                <Pressable
                  onPress={closeModal}
                  className="h-9 w-9 rounded-full items-center justify-center"
                  style={{ backgroundColor: colors.soft }}
                >
                  <Feather name="x" size={18} color={colors.text} />
                </Pressable>
              </View>

              {formError ? (
                <View className="flex-row items-center rounded-2xl px-4 py-3 mb-4" style={{ backgroundColor: colors.pink }}>
                  <Feather name="alert-circle" size={15} color={colors.accent} />
                  <Text className="flex-1 ml-2.5 text-[12px] font-semibold" style={{ color: colors.accent }}>
                    {formError}
                  </Text>
                </View>
              ) : null}

              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
                  SERVICE NAME
                </Text>
                <View
                  className="rounded-xl px-4 mb-4 justify-center"
                  style={{ backgroundColor: colors.soft, height: 48 }}
                >
                  <TextInput
                    placeholder="e.g. Royal Beard Grooming"
                    placeholderTextColor={colors.placeholder}
                    value={newName}
                    onChangeText={setNewName}
                    className="text-[15px] font-semibold p-0"
                    style={{ color: colors.text }}
                  />
                </View>

                <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
                  CATEGORY (OPTIONAL)
                </Text>
                <View
                  className="rounded-xl px-4 mb-3 justify-center"
                  style={{ backgroundColor: colors.soft, height: 48 }}
                >
                  <TextInput
                    placeholder={`e.g. Haircuts, Facial, Spa (default: ${DEFAULT_CATEGORY})`}
                    placeholderTextColor={colors.placeholder}
                    value={newCategory}
                    onChangeText={setNewCategory}
                    maxLength={24}
                    autoCapitalize="words"
                    className="text-[15px] font-semibold p-0"
                    style={{ color: colors.text }}
                  />
                </View>
                {categories.length > 0 ? (
                  <View className="flex-row flex-wrap gap-2 mb-4">
                    {categories.map((cat) => {
                      const on = newCategory.trim().toLowerCase() === cat.toLowerCase();
                      return (
                        <Pressable
                          key={cat}
                          onPress={() => setNewCategory(cat)}
                          className="flex-row items-center rounded-full px-3.5 py-2"
                          style={{ backgroundColor: on ? colors.dark : colors.soft }}
                        >
                          {on ? (
                            <Feather name="check" size={12} color={colors.onDark} style={{ marginRight: 4 }} />
                          ) : null}
                          <Text
                            className="font-bold text-[12px]"
                            style={{ color: on ? colors.onDark : colors.muted }}
                          >
                            {cat}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <View className="mb-1" />
                )}

                <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
                  DURATION (MINUTES)
                </Text>
                <View
                  className="rounded-xl px-4 mb-4 justify-center"
                  style={{ backgroundColor: colors.soft, height: 48 }}
                >
                  <TextInput
                    placeholder="e.g. 30"
                    placeholderTextColor={colors.placeholder}
                    keyboardType="number-pad"
                    value={newDuration}
                    onChangeText={(v) => setNewDuration(v.replace(/[^0-9]/g, ''))}
                    className="text-[15px] font-semibold p-0"
                    style={{ color: colors.text }}
                  />
                </View>

                <Text className="text-[11px] font-bold tracking-wider mb-2" style={{ color: colors.muted }}>
                  PRICE (INR ₹)
                </Text>
                <View
                  className="rounded-xl px-4 mb-6 justify-center"
                  style={{ backgroundColor: colors.soft, height: 48 }}
                >
                  <TextInput
                    placeholder="e.g. 350"
                    placeholderTextColor={colors.placeholder}
                    keyboardType="decimal-pad"
                    value={newPrice}
                    onChangeText={(v) => setNewPrice(v.replace(/[^0-9.]/g, ''))}
                    className="text-[15px] font-semibold p-0"
                    style={{ color: colors.text }}
                  />
                </View>

                <Pressable
                  onPress={handleSaveService}
                  disabled={saving}
                  className="items-center rounded-full py-[18px] active:opacity-90"
                  style={{ backgroundColor: colors.accent, opacity: saving ? 0.7 : 1 }}
                >
                  {saving ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text className="text-white font-extrabold text-[15px]">
                      {editingServiceId ? 'Update Service' : 'Save Service'}
                    </Text>
                  )}
                </Pressable>
              </ScrollView>
            </Pressable>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}