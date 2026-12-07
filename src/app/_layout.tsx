import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import '../../global.css';
import { ThemeProviderWrapper } from '@/context/ThemeContext';
import { AuthProvider } from '@/context/AuthContext';
import AnimatedSplash from '@/components/AnimatedSplash';

// keep the native splash visible until our animated one is ready to cover the app
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  return (
    <ThemeProviderWrapper>
      <AuthProvider>
        <Stack screenOptions={{ headerShown: false }} />
        {showSplash && <AnimatedSplash onFinish={() => setShowSplash(false)} />}
      </AuthProvider>
    </ThemeProviderWrapper>
  );
}