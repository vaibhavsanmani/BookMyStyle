import { Stack } from 'expo-router';
import '../../global.css';
import { ThemeProviderWrapper } from '@/context/ThemeContext';
import { AuthProvider } from '@/context/AuthContext';

export default function RootLayout() {
  return (
    <ThemeProviderWrapper>
      <AuthProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </AuthProvider>
    </ThemeProviderWrapper>
  );
}
