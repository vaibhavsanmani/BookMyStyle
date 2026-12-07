import { useEffect, useRef } from 'react';
import { Tabs, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Animated, Platform, View } from 'react-native';
import { useTheme } from '@/context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';

function AnimatedTabIcon({
  name,
  outlineName,
  activeColor,
  inactiveColor,
  focused,
  size = 24,
}: {
  name: any;
  outlineName: any;
  activeColor: string;
  inactiveColor: string;
  focused: boolean;
  size?: number;
}) {
  const anim = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(anim, {
      toValue: focused ? 1 : 0,
      duration: 220,
      useNativeDriver: false,
    }).start();
  }, [focused, anim]);

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.15],
  });

  return (
    <View className="items-center justify-center h-full">
      <Animated.View style={{ transform: [{ scale }], position: 'relative', width: size, height: size }}>
        {/* Outlined Inactive Icon (Fades Out) */}
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          }}
        >
          <Ionicons name={outlineName} size={size} color={inactiveColor} />
        </Animated.View>

        {/* Solid Filled Active Icon (Smoothly Scales & Fades In with Fill Color) */}
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            opacity: anim,
            transform: [
              {
                scale: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.65, 1],
                }),
              },
            ],
          }}
        >
          <Ionicons name={name} size={size} color={activeColor} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

export default function TabLayout() {
  const { isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();

  // Role Guard: Redirect owners and barbers away from customer tabs
  useEffect(() => {
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .maybeSingle();
          let role = profile?.role || user.user_metadata?.role;
          if (!role || role === 'customer') {
            const { data: shop } = await supabase
              .from('shops')
              .select('id')
              .eq('owner_id', user.id)
              .limit(1)
              .maybeSingle();
            if (shop) role = 'owner';
          }
          if (role === 'owner') {
            router.replace('/(owner)/dashboard' as any);
          } else if (role === 'barber') {
            router.replace('/(employee)/schedule' as any);
          }
        }
      } catch {}
    })();
  }, []);

  const activeColor = isDarkMode ? '#ffffff' : '#BD003D';
  const inactiveColor = isDarkMode ? '#71717a' : '#a1a1aa';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: activeColor,
        tabBarInactiveTintColor: inactiveColor,
        tabBarShowLabel: true,
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '700',
          letterSpacing: -0.2,
          marginTop: -2,
        },
        tabBarStyle: {
          position: 'relative',
          backgroundColor: isDarkMode ? '#09090b' : '#ffffff',
          borderTopWidth: 1,
          borderTopColor: isDarkMode ? '#27272a' : '#f4f4f5',
          height: Platform.OS === 'ios' ? 88 : 60 + (insets.bottom > 0 ? insets.bottom : 10),
          paddingTop: 8,
          paddingBottom: Platform.OS === 'ios' ? 28 : (insets.bottom > 0 ? insets.bottom : 10),
          elevation: 8,
        },
        tabBarItemStyle: {
          paddingVertical: 2,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Explore',
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon
              name="compass"
              outlineName="compass-outline"
              activeColor={activeColor}
              inactiveColor={inactiveColor}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="bookings"
        options={{
          title: 'Bookings',
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon
              name="calendar"
              outlineName="calendar-outline"
              activeColor={activeColor}
              inactiveColor={inactiveColor}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="favorites"
        options={{
          title: 'Favorites',
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon
              name="heart"
              outlineName="heart-outline"
              activeColor={activeColor}
              inactiveColor={inactiveColor}
              focused={focused}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ focused }) => (
            <AnimatedTabIcon
              name="person"
              outlineName="person-outline"
              activeColor={activeColor}
              inactiveColor={inactiveColor}
              focused={focused}
            />
          ),
        }}
      />
    </Tabs>
  );
}
