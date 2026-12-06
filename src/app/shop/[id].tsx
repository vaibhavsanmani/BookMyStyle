import { useState, useEffect } from 'react';
import { Text, View, ScrollView, Pressable, Image, Modal, TextInput, Keyboard } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { Feather, Ionicons } from '@expo/vector-icons';
import { supabase } from '@/lib/supabase';
import { reviewService } from '@/services/api';
import { useAuth } from '@/context/AuthContext';

const SHOP_DATA = {
  id: '1',
  name: 'Blade & Fade Studio',
  rating: 4.9,
  reviewsCount: 128,
  address: 'Tarabai Park, Kolhapur',
  about: 'Premium barbershop offering traditional hot towel shaves, precision fades, and modern styling services in a comfortable atmosphere.',
  image: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=800&auto=format&fit=crop',
  barbers: [
    { id: 'any', name: 'Any Barber', role: 'First available', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=200&auto=format&fit=crop' },
    { id: 'b1', name: 'Alex Rivera', role: 'Master Barber', avatar: 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?q=80&w=200&auto=format&fit=crop' },
    { id: 'b2', name: 'Marco Rossi', role: 'Fade Specialist', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=200&auto=format&fit=crop' },
  ],
  dates: [
    { day: 'Sun', date: '12', dateStr: '2026-10-12' },
    { day: 'Mon', date: '13', dateStr: '2026-10-13' },
    { day: 'Tue', date: '14', dateStr: '2026-10-14' },
    { day: 'Wed', date: '15', dateStr: '2026-10-15' },
    { day: 'Thu', date: '16', dateStr: '2026-10-16' },
    { day: 'Fri', date: '17', dateStr: '2026-10-17' },
    { day: 'Sat', date: '18', dateStr: '2026-10-18' },
  ],
  times: ['10:30 AM', '11:30 AM', '12:30 PM', '01:30 PM', '02:30 PM', '03:30 PM', '04:30 PM'],
  services: [
    { id: 's1', name: 'Classic Haircut', duration: '30 mins', price: 350, description: 'Precision haircut & styling' },
    { id: 's2', name: 'Beard Trim & Shape Up', duration: '20 mins', price: 200, description: 'Sculpting & hot towel' },
  ],
};

export default function ShopDetailsScreen() {
  const { id } = useLocalSearchParams();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<'booking' | 'about' | 'reviews'>('booking');
  const [selectedBarber, setSelectedBarber] = useState(SHOP_DATA.barbers[0].name);
  const [selectedDate, setSelectedDate] = useState('15');
  const [selectedTime, setSelectedTime] = useState('11:30 AM');
  const [isFavorite, setIsFavorite] = useState(false);
  const [servicesList, setServicesList] = useState(SHOP_DATA.services);
  const [shopInfo, setShopInfo] = useState({
    name: 'Blade & Fade Studio',
    address: 'Tarabai Park, Kolhapur',
    about: 'Premium barbershop offering traditional hot towel shaves, precision fades, and modern styling services.',
    image: 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=800&auto=format&fit=crop',
  });

  const [reviewsList, setReviewsList] = useState<any[]>([]);
  const [isReviewModalVisible, setIsReviewModalVisible] = useState(false);
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState('');

  useEffect(() => {
    async function loadDynamicData() {
      try {
        if (id) {
          const { data: shopRecord } = await supabase.from('shops').select('*').eq('id', id).single();
          if (shopRecord) {
            setShopInfo({
              name: shopRecord.name || 'Salon',
              address: shopRecord.address || 'Kolhapur',
              about: shopRecord.about || 'Professional salon services in Kolhapur.',
              image: shopRecord.image_url || 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?q=80&w=800&auto=format&fit=crop',
            });
          }
        }

        const { data: sData } = await supabase.from('services').select('*');
        if (sData && sData.length > 0) {
          setServicesList(sData.map((s: any) => ({
            id: s.id,
            name: s.name,
            duration: s.duration || '30 mins',
            price: typeof s.price === 'number' ? s.price : parseInt(String(s.price).replace(/[^\d]/g, ''), 10) || 350,
            description: s.description || 'Professional grooming service',
          })));
        }

        const { data: rData } = await reviewService.getReviews(String(id || '1'));
        if (rData) {
          setReviewsList(rData);
        }
      } catch (e) {}
    }
    loadDynamicData();
  }, [id]);

  const handleSubmitReview = async () => {
    if (!newComment) return;
    const userName = user?.fullName || 'Customer';
    const { data } = await reviewService.addReview(String(id || '1'), userName, newRating, newComment);
    if (data) {
      setReviewsList(prev => [data, ...prev]);
    } else {
      setReviewsList(prev => [{ id: String(Date.now()), user_name: userName, rating: newRating, comment: newComment, created_at: 'Just now' }, ...prev]);
    }
    setNewComment('');
    setIsReviewModalVisible(false);
  };

  const handleBookNow = () => {
    router.push({
      pathname: '/checkout',
      params: {
        shopId: id || SHOP_DATA.id,
        barberName: selectedBarber,
        selectedDate: `2026-10-${selectedDate}`,
        selectedTime,
        totalPrice: '350',
      },
    });
  };

  const averageRating = reviewsList.length > 0
    ? (reviewsList.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1)
    : '0.0';

  return (
    <View className="flex-1 bg-white">
      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 160 }} showsVerticalScrollIndicator={false}>
        {/* 1. Hero Banner with Clean Overlay Buttons */}
        <View className="relative h-80 w-full bg-zinc-900">
          <Image source={{ uri: shopInfo.image }} className="w-full h-full" resizeMode="cover" />

          {/* Back Button */}
          <Pressable
            onPress={() => router.back()}
            className="absolute top-14 left-5 w-11 h-11 bg-white/95 rounded-full items-center justify-center shadow-lg active:opacity-80"
          >
            <Feather name="arrow-left" size={22} color="#09090b" />
          </Pressable>

          {/* More Options Button */}
          <Pressable
            className="absolute top-14 right-5 w-11 h-11 bg-white/95 rounded-full items-center justify-center shadow-lg active:opacity-80"
          >
            <Feather name="more-horizontal" size={22} color="#09090b" />
          </Pressable>
        </View>

        {/* 2. Overlapping Professional Rounded Card */}
        <View className="bg-white -mt-10 rounded-t-[36px] pt-6 px-5 shadow-2xl border-t border-zinc-100">
          {/* Shop Title & Favorite Heart */}
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-zinc-900 font-extrabold text-2xl flex-1 mr-2" numberOfLines={1}>
              {shopInfo.name}
            </Text>
            <Pressable
              onPress={() => setIsFavorite(!isFavorite)}
              className="w-12 h-12 bg-zinc-50 rounded-full items-center justify-center border border-zinc-200 shadow-sm active:opacity-80"
            >
              <Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={24} color="#ef4444" />
            </Pressable>
          </View>

          {/* Rating & Subtitle */}
          <View className="flex-row items-center mb-6">
            <Ionicons name="star" size={16} color="#f59e0b" />
            <Text className="text-zinc-900 font-bold text-sm ml-1.5">{averageRating}</Text>
            <Text className="text-zinc-400 text-sm ml-1">({reviewsList.length} reviews)</Text>
            <Text className="text-zinc-300 mx-2">•</Text>
            <Text className="text-amber-600 font-semibold text-sm">Pro Barber Shop</Text>
          </View>

          {/* 3. Segmented Tabs */}
          <View className="flex-row bg-zinc-100 p-1.5 rounded-2xl mb-6 border border-zinc-200">
            <Pressable
              onPress={() => setActiveTab('booking')}
              className={`flex-1 py-3 rounded-xl items-center justify-center ${
                activeTab === 'booking' ? 'bg-zinc-900 shadow-sm' : 'bg-transparent'
              }`}
            >
              <Text className={`font-bold text-xs ${activeTab === 'booking' ? 'text-white' : 'text-zinc-600'}`}>
                Booking
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setActiveTab('about')}
              className={`flex-1 py-3 rounded-xl items-center justify-center ${
                activeTab === 'about' ? 'bg-zinc-900 shadow-sm' : 'bg-transparent'
              }`}
            >
              <Text className={`font-bold text-xs ${activeTab === 'about' ? 'text-white' : 'text-zinc-600'}`}>
                About
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setActiveTab('reviews')}
              className={`flex-1 py-3 rounded-xl items-center justify-center ${
                activeTab === 'reviews' ? 'bg-zinc-900 shadow-sm' : 'bg-transparent'
              }`}
            >
              <Text className={`font-bold text-xs ${activeTab === 'reviews' ? 'text-white' : 'text-zinc-600'}`}>
                Reviews
              </Text>
            </Pressable>
          </View>

          {activeTab === 'booking' && (
            <>
              {/* Select Barber */}
              <Text className="text-zinc-900 font-bold text-base mb-3">Select Barber</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-row mb-6 -mx-5 px-5">
                {SHOP_DATA.barbers.map((barber) => {
                  const isSelected = selectedBarber === barber.name;
                  const averageRating = reviewsList.length > 0
    ? (reviewsList.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1)
    : '0.0';

  return (
                    <Pressable
                      key={barber.id}
                      onPress={() => setSelectedBarber(barber.name)}
                      className={`mr-3 p-3 rounded-2xl border flex-row items-center ${
                        isSelected ? 'bg-zinc-900 border-zinc-900' : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <Image source={{ uri: barber.avatar }} className="w-10 h-10 rounded-full mr-2.5" />
                      <View>
                        <Text className={`font-bold text-xs ${isSelected ? 'text-white' : 'text-zinc-900'}`}>
                          {barber.name}
                        </Text>
                        <Text className={`text-[10px] ${isSelected ? 'text-zinc-400' : 'text-zinc-500'}`}>
                          {barber.role}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Month & Year Header */}
              <Text className="text-zinc-900 font-bold text-base mb-3">October 2026</Text>

              {/* Horizontal Date Strip */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-row mb-6 -mx-5 px-5">
                {SHOP_DATA.dates.map((item) => {
                  const isSelected = selectedDate === item.date;
                  const averageRating = reviewsList.length > 0
    ? (reviewsList.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1)
    : '0.0';

  return (
                    <Pressable
                      key={item.date}
                      onPress={() => setSelectedDate(item.date)}
                      className={`mr-3 py-3.5 px-3 rounded-2xl items-center justify-center border w-16 ${
                        isSelected
                          ? 'bg-[#FF385C] border-[#FF385C] shadow-md'
                          : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <Text className={`text-[10px] font-semibold mb-1.5 ${isSelected ? 'text-zinc-950 font-bold' : 'text-zinc-400'}`}>
                        {item.day}
                      </Text>
                      <Text className={`text-base font-extrabold ${isSelected ? 'text-zinc-950' : 'text-zinc-900'}`}>
                        {item.date}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Time Header */}
              <Text className="text-zinc-900 font-bold text-base mb-3">Available Time Slots</Text>

              {/* Multi-row Time Slots (One line after another with AM/PM) */}
              <View className="flex-row flex-wrap gap-2.5 mb-6">
                {SHOP_DATA.times.map((timeSlot) => {
                  const isSelected = selectedTime === timeSlot;
                  const averageRating = reviewsList.length > 0
    ? (reviewsList.reduce((sum: number, r: any) => sum + (Number(r.rating) || 5), 0) / reviewsList.length).toFixed(1)
    : '0.0';

  return (
                    <Pressable
                      key={timeSlot}
                      onPress={() => setSelectedTime(timeSlot)}
                      className={`w-[30%] py-3 rounded-xl border items-center justify-center ${
                        isSelected
                          ? 'bg-[#FF385C] border-[#FF385C] shadow-md'
                          : 'bg-zinc-50 border-zinc-200'
                      }`}
                    >
                      <Text className={`font-bold text-xs ${isSelected ? 'text-zinc-950' : 'text-zinc-700'}`}>
                        {timeSlot}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          {activeTab === 'about' && (
            <View className="py-4 mb-6">
              <Text className="text-zinc-900 font-bold text-base mb-2">About the Shop</Text>
              <Text className="text-zinc-600 text-sm leading-6 mb-4">{shopInfo.about}</Text>
              <Text className="text-zinc-900 font-bold text-base mb-2">Address</Text>
              <View className="flex-row items-center">
                <Feather name="map-pin" size={16} color="#71717a" />
                <Text className="text-zinc-600 text-sm ml-2">{shopInfo.address}</Text>
              </View>
            </View>
          )}

          {activeTab === 'reviews' && (
            <View className="py-4 mb-6">
              <View className="flex-row items-center justify-between mb-4">
                <View className="flex-row items-center">
                  <Ionicons name="star" size={20} color="#f59e0b" />
                  <Text className="text-zinc-900 font-bold text-lg ml-2">Reviews ({reviewsList.length})</Text>
                </View>
                <Pressable
                  onPress={() => setIsReviewModalVisible(true)}
                  className="bg-[#FF385C] px-4 py-2 rounded-full active:opacity-90 shadow-sm"
                >
                  <Text className="text-white font-bold text-xs">Write a Review</Text>
                </Pressable>
              </View>

              {reviewsList.length === 0 ? (
                <View className="py-10 items-center justify-center bg-zinc-50 rounded-2xl border border-zinc-200">
                  <Text className="text-zinc-400 text-xs">No reviews yet. Be the first to review!</Text>
                </View>
              ) : (
                reviewsList.map((rev: any) => (
                  <View key={rev.id} className="bg-zinc-50 p-4 rounded-2xl border border-zinc-200 mb-3">
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-zinc-900 font-bold text-sm">{rev.user_name || rev.userName || 'Customer'}</Text>
                      <View className="flex-row items-center">
                        <Ionicons name="star" size={14} color="#f59e0b" />
                        <Text className="text-zinc-800 font-bold text-xs ml-1">{rev.rating || 5}.0</Text>
                      </View>
                    </View>
                    <Text className="text-zinc-500 text-[10px] mb-2">{rev.created_at ? new Date(rev.created_at).toLocaleDateString() : 'Recently'}</Text>
                    <Text className="text-zinc-700 text-xs leading-5">{rev.comment}</Text>
                  </View>
                ))
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* 4. Professional Bottom Summary & Book Now Bar */}
      <View className="absolute bottom-0 left-0 right-0 bg-white border-t border-zinc-200 px-5 pt-4 pb-8 shadow-2xl">
        <View className="bg-zinc-50 p-3.5 rounded-2xl border border-zinc-200 flex-row items-center justify-between mb-4">
          <View className="flex-row items-center">
            <Feather name="calendar" size={16} color="#18181b" />
            <Text className="text-zinc-900 font-bold text-xs ml-2">
              Wed, Oct {selectedDate} • {selectedTime}
            </Text>
          </View>
          <Text className="text-zinc-900 font-extrabold text-sm">₹350.00</Text>
        </View>

        <Pressable
          onPress={handleBookNow}
          className="bg-[#FF385C] py-4 rounded-2xl items-center shadow-lg active:opacity-90"
        >
          <Text className="text-white font-extrabold text-base">Book Now</Text>
        </Pressable>
      </View>

      {/* WRITE REVIEW MODAL */}
      <Modal
        visible={isReviewModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsReviewModalVisible(false)}
      >
        <Pressable onPress={Keyboard.dismiss} className="flex-1 bg-black/75 justify-end">
          <Pressable onPress={(e) => e.stopPropagation()} className="bg-white rounded-t-3xl p-6 shadow-2xl">
            <View className="flex-row items-center justify-between mb-4 pb-3 border-b border-zinc-100">
              <Text className="font-extrabold text-lg text-zinc-900">Write a Review</Text>
              <Pressable onPress={() => setIsReviewModalVisible(false)} className="w-8 h-8 rounded-full bg-zinc-100 items-center justify-center">
                <Feather name="x" size={18} color="#18181b" />
              </Pressable>
            </View>

            <Text className="text-zinc-400 font-bold text-xs uppercase tracking-wider mb-2">Rating (1 to 5 Stars)</Text>
            <View className="flex-row gap-2 mb-4">
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable
                  key={star}
                  onPress={() => setNewRating(star)}
                  className={`w-12 h-12 rounded-2xl border items-center justify-center ${
                    newRating >= star ? 'bg-amber-500 border-amber-500' : 'bg-zinc-50 border-zinc-200'
                  }`}
                >
                  <Ionicons name="star" size={20} color={newRating >= star ? '#ffffff' : '#a1a1aa'} />
                </Pressable>
              ))}
            </View>

            <Text className="text-zinc-400 font-bold text-xs uppercase tracking-wider mb-2">Your Review</Text>
            <TextInput
              placeholder="Write about your experience..."
              placeholderTextColor="#a1a1aa"
              multiline
              numberOfLines={3}
              value={newComment}
              onChangeText={setNewComment}
              className="border border-zinc-200 bg-zinc-50 px-4 py-3.5 rounded-2xl font-medium text-sm text-zinc-900 mb-6"
              style={{ textAlignVertical: 'top', height: 90 }}
            />

            <Pressable
              onPress={handleSubmitReview}
              className="bg-[#FF385C] py-4 rounded-full items-center active:opacity-90 shadow-md"
            >
              <Text className="text-white font-bold text-sm">Submit Review</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
