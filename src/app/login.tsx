import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { authService } from '@/services/auth';
import { supabase } from '@/lib/supabase';

type AuthMethod = 'phone' | 'email';
type FieldErrors = { identifier?: boolean; password?: boolean };

export default function LoginScreen() {
  const { isDarkMode } = useTheme();
  const { setUser } = useAuth();

  const colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F6F1F1',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#A8A2A5',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    track: isDarkMode ? '#27272A' : '#EDEAEA',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    accent: '#BD003D',
  };

  const cardShadow = {
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  } as const;

  const [authMethod, setAuthMethod] = useState<AuthMethod>('phone');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const otpInputRef = useRef<any>(null);

  const scrollViewRef = useRef<any>(null);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }
    );
    return () => showSub.remove();
  }, []);

  const haptic = async (type: Haptics.NotificationFeedbackType) => {
    try {
      await Haptics.notificationAsync(type);
    } catch {}
  };

  const switchMethod = (m: AuthMethod) => {
    setAuthMethod(m);
    setIdentifier('');
    setPassword('');
    setOtpSent(false);
    setOtpCode('');
    setFieldErrors({});
    setErrorMessage(null);
  };

  const resolveLoginEmail = async (id: string): Promise<string> => {
    const raw = id.trim();
    if (raw.includes('@')) return raw.toLowerCase();

    const cleanPhone = raw.replace(/[^\d]/g, '');

    try {
      const { data } = await supabase.rpc('login_email_for_phone', {
        p_phone: raw,
        p_role: 'customer',
      });
      if (data) return String(data).toLowerCase();
    } catch {}

    try {
      const { data: matchedProfile } = await supabase
        .from('profiles')
        .select('email')
        .or(`phone.eq.${cleanPhone},phone.eq.+91${cleanPhone},phone.eq.${raw}`)
        .maybeSingle();

      if (matchedProfile?.email) {
        return matchedProfile.email.toLowerCase();
      }
    } catch {}

    return `${cleanPhone}@bookmystyle.com`;
  };

  const handleLogin = async () => {
    setErrorMessage(null);
    const newErrors: FieldErrors = {};

    if (!identifier.trim()) newErrors.identifier = true;
    if (authMethod === 'email' && !password.trim()) newErrors.password = true;

    if (Object.keys(newErrors).length > 0) {
      setFieldErrors(newErrors);
      setErrorMessage('Please fill in the fields marked in red.');
      haptic(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setIsLoading(true);

    if (authMethod === 'phone') {
      if (!otpSent) {
        const { error } = await authService.sendOtp(identifier.trim());
        setIsLoading(false);
        if (error) {
          setErrorMessage(error);
          haptic(Haptics.NotificationFeedbackType.Error);
        } else {
          setOtpSent(true);
          haptic(Haptics.NotificationFeedbackType.Success);
        }
        return;
      } else {
        if (otpCode.length < 6) {
          setIsLoading(false);
          setErrorMessage('Enter the 6-digit code received on SMS.');
          haptic(Haptics.NotificationFeedbackType.Error);
          return;
        }

        const { session, profile, error } = await authService.verifyOtp(identifier.trim(), otpCode);
        setIsLoading(false);

        if (error || !session) {
          setErrorMessage(error || 'Invalid OTP code.');
          haptic(Haptics.NotificationFeedbackType.Error);
          return;
        }

        haptic(Haptics.NotificationFeedbackType.Success);
        const userRole = profile?.role || session.user.user_metadata?.role || 'customer';

        setUser({
          id: profile?.id || session.user.id,
          fullName: profile?.full_name || session.user.user_metadata?.full_name || 'User',
          email: profile?.email || session.user.email || '',
          role: userRole,
          phone: identifier.trim(),
        });

        if (userRole === 'owner') router.replace('/(owner)/dashboard');
        else if (userRole === 'barber') router.replace('/(employee)/schedule');
        else router.replace('/(tabs)');
        return;
      }
    }

    const emailToUse = await resolveLoginEmail(identifier.trim());
    const { session, profile, error } = await authService.signIn(emailToUse, password);
    setIsLoading(false);

    if (error || !session) {
      setErrorMessage(error || 'Invalid credentials. Please check your details and try again.');
      haptic(Haptics.NotificationFeedbackType.Error);
      return;
    }

    haptic(Haptics.NotificationFeedbackType.Success);
    const userRole = profile?.role || 'customer';

    setUser({
      id: profile?.id || session.user.id,
      fullName:
        profile?.full_name ||
        session.user.user_metadata?.full_name ||
        session.user.email?.split('@')[0] ||
        'User',
      email: profile?.email || emailToUse,
      role: userRole,
      phone: profile?.phone || identifier,
    });

    if (userRole === 'owner') router.replace('/(owner)/dashboard');
    else if (userRole === 'barber') router.replace('/(employee)/schedule');
    else router.replace('/(tabs)');
  };

  const handleForgot = async () => {
    const id = identifier.trim();
    if (!id) {
      setErrorMessage('Enter your email or phone number first, then tap Forgot password.');
      return;
    }

    const email = await resolveLoginEmail(id);
    if (email.endsWith('@bookmystyle.com')) {
      setErrorMessage('We could not find an email for that phone number. Switch to Email and enter yours.');
      return;
    }

    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) {
      setErrorMessage(error.message);
      return;
    }
    Alert.alert('Check your email', `We sent a password reset link to ${email}.`);
  };

  const inputCard = (hasError?: boolean) => ({
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: hasError ? colors.accent : 'transparent',
    ...cardShadow,
  });

  return (
    <SafeAreaView
      className="flex-1"
      edges={['top', 'bottom']}
      style={{ backgroundColor: colors.background }}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        {/* HEADER */}
        <View className="flex-row items-center px-4 py-2">
          <Pressable
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/');
              }
            }}
            className="h-12 w-12 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="chevron-left" size={24} color={colors.text} />
          </Pressable>

          <View className="flex-1 items-center pr-12">
            <Text className="font-extrabold text-[18px]" style={{ color: colors.text }}>
              BookMyStyle
            </Text>
            <Text className="text-[12px]" style={{ color: colors.muted }}>
              Client Account
            </Text>
          </View>
        </View>

        <ScrollView
          ref={scrollViewRef}
          className="flex-1"
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingBottom: 60 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* TITLE */}
          <Text
            className="font-extrabold text-[32px] leading-[38px] mt-4 mb-2"
            style={{ color: colors.text }}
          >
            {authMethod === 'phone' ? 'Log in with phone' : 'Log in with email'}
          </Text>
          <Text className="text-[15px] leading-[22px]" style={{ color: colors.muted }}>
            {authMethod === 'phone'
              ? 'Enter your mobile number to receive an instant verification code.'
              : 'Enter your account email and password to continue.'}
          </Text>

          {/* METHOD TOGGLE */}
          <View
            className="flex-row rounded-full p-1.5 mt-6"
            style={{ backgroundColor: colors.track }}
          >
            {(
              [
                { id: 'phone', label: 'Phone Number', icon: 'cellphone' },
                { id: 'email', label: 'Email', icon: 'email-outline' },
              ] as const
            ).map((m) => {
              const on = authMethod === m.id;
              return (
                <Pressable
                  key={m.id}
                  onPress={() => switchMethod(m.id)}
                  className="flex-1 flex-row items-center justify-center rounded-full py-3.5"
                  style={on ? { backgroundColor: colors.card, ...cardShadow } : undefined}
                >
                  <MaterialCommunityIcons
                    name={m.icon}
                    size={19}
                    color={on ? colors.accent : colors.muted}
                  />
                  <Text
                    className="ml-2 font-semibold text-[14px]"
                    style={{ color: on ? colors.text : colors.muted }}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* ERROR BANNER */}
          {errorMessage ? (
            <View
              className="flex-row items-center rounded-2xl px-4 py-3.5 mt-5"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="alert-circle" size={17} color={colors.accent} />
              <Text
                className="flex-1 ml-3 font-semibold text-[13px] leading-[18px]"
                style={{ color: colors.accent }}
              >
                {errorMessage}
              </Text>
            </View>
          ) : null}

          {/* IDENTIFIER */}
          <View
            className="rounded-2xl px-4 py-4 mt-4"
            style={inputCard(fieldErrors.identifier)}
          >
            <Text
              className="text-[11px] tracking-wider font-bold mb-2"
              style={{ color: colors.muted }}
            >
              {authMethod === 'phone' ? 'PHONE NUMBER' : 'EMAIL ADDRESS'}
            </Text>
            <View className="flex-row items-center">
              <Feather
                name={authMethod === 'phone' ? 'phone' : 'mail'}
                size={19}
                color={fieldErrors.identifier ? colors.accent : colors.muted}
              />
              <TextInput
                placeholder={authMethod === 'phone' ? '98765 43210' : 'alex.morgan@example.com'}
                placeholderTextColor={colors.placeholder}
                keyboardType={authMethod === 'phone' ? 'phone-pad' : 'email-address'}
                autoCapitalize="none"
                autoCorrect={false}
                value={identifier}
                onChangeText={(t) => {
                  setFieldErrors((p) => ({ ...p, identifier: false }));
                  setErrorMessage(null);
                  setIdentifier(t);
                  if (authMethod === 'phone') setOtpSent(false);
                }}
                className="flex-1 ml-3 text-[15px] font-semibold p-0"
                style={{ color: colors.text }}
              />
            </View>
          </View>

          {/* OTP BOXES IF PHONE & OTP SENT */}
          {authMethod === 'phone' && otpSent ? (
            <View className="rounded-2xl p-4 mt-3.5" style={{ backgroundColor: colors.card, ...cardShadow }}>
              <Text className="text-[11px] tracking-wider font-bold mb-2" style={{ color: colors.muted }}>
                ENTER 6-DIGIT OTP CODE
              </Text>
              <View className="relative items-center my-2">
                <TextInput
                  ref={otpInputRef}
                  value={otpCode}
                  onChangeText={async (text) => {
                    const clean = text.replace(/[^\d]/g, '').slice(0, 6);
                    setOtpCode(clean);
                    if (clean.length === 6) {
                      setIsLoading(true);
                      const { session, profile, error } = await authService.verifyOtp(identifier.trim(), clean);
                      setIsLoading(false);
                      if (error || !session) {
                        setErrorMessage(error || 'Invalid OTP code.');
                        haptic(Haptics.NotificationFeedbackType.Error);
                      } else {
                        haptic(Haptics.NotificationFeedbackType.Success);
                        const userRole = profile?.role || session.user.user_metadata?.role || 'customer';
                        setUser({
                          id: profile?.id || session.user.id,
                          fullName: profile?.full_name || session.user.user_metadata?.full_name || 'User',
                          email: profile?.email || session.user.email || '',
                          role: userRole,
                          phone: identifier.trim(),
                        });
                        if (userRole === 'owner') router.replace('/(owner)/dashboard');
                        else if (userRole === 'barber') router.replace('/(employee)/schedule');
                        else router.replace('/(tabs)');
                      }
                    }
                  }}
                  keyboardType="number-pad"
                  maxLength={6}
                  style={{ position: 'absolute', opacity: 0, width: '100%', height: 50 }}
                />

                <Pressable onPress={() => otpInputRef.current?.focus()} className="flex-row gap-2 justify-center w-full">
                  {[0, 1, 2, 3, 4, 5].map((index) => {
                    const digit = otpCode[index] ?? '';
                    const focused = otpCode.length === index || (otpCode.length === 6 && index === 5);
                    return (
                      <View
                        key={index}
                        className="h-12 w-11 rounded-2xl items-center justify-center border-2"
                        style={{
                          backgroundColor: colors.soft,
                          borderColor: focused ? colors.accent : colors.border,
                        }}
                      >
                        <Text className="font-black text-[20px]" style={{ color: colors.text }}>
                          {digit}
                        </Text>
                      </View>
                    );
                  })}
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* PASSWORD IF EMAIL */}
          {authMethod === 'email' ? (
            <View
              className="rounded-2xl px-4 py-4 mt-3.5"
              style={inputCard(fieldErrors.password)}
            >
              <View className="flex-row items-center justify-between mb-2">
                <Text
                  className="text-[11px] tracking-wider font-bold"
                  style={{ color: colors.muted }}
                >
                  PASSWORD
                </Text>
                <View className="flex-row items-center">
                  <Feather name="shield" size={11} color={colors.accent} />
                  <Text className="ml-1 font-bold text-[10px]" style={{ color: colors.accent }}>
                    Protected & Encrypted
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center">
                <Feather
                  name="lock"
                  size={19}
                  color={fieldErrors.password ? colors.accent : colors.muted}
                />
                <TextInput
                  placeholder="Enter your password"
                  placeholderTextColor={colors.placeholder}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={password}
                  onChangeText={(t) => {
                    setFieldErrors((p) => ({ ...p, password: false }));
                    setErrorMessage(null);
                    setPassword(t);
                  }}
                  onSubmitEditing={handleLogin}
                  returnKeyType="go"
                  className="flex-1 ml-3 text-[15px] font-semibold p-0"
                  style={{ color: colors.text }}
                />
                <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={10}>
                  <Feather
                    name={showPassword ? 'eye-off' : 'eye'}
                    size={21}
                    color={colors.text}
                  />
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* OPTIONS ROW */}
          <View className="flex-row items-center justify-between mt-5 mb-5">
            <Pressable
              onPress={() => setKeepSignedIn((v) => !v)}
              className="flex-row items-center"
              hitSlop={8}
            >
              <View
                className="h-6 w-6 rounded-md items-center justify-center"
                style={{
                  backgroundColor: keepSignedIn ? colors.accent : 'transparent',
                  borderWidth: 1.5,
                  borderColor: keepSignedIn ? colors.accent : colors.muted,
                }}
              >
                {keepSignedIn ? <Feather name="check" size={15} color="#FFFFFF" /> : null}
              </View>
              <Text className="ml-3 text-[15px]" style={{ color: colors.text }}>
                Keep me signed in
              </Text>
            </Pressable>

            {authMethod === 'email' ? (
              <Pressable onPress={handleForgot} hitSlop={8}>
                <Text className="font-bold text-[14px]" style={{ color: colors.accent }}>
                  Forgot password?
                </Text>
              </Pressable>
            ) : null}
          </View>

          {/* PRIMARY CTA */}
          <Pressable
            onPress={handleLogin}
            disabled={isLoading}
            className="rounded-2xl py-[18px] flex-row items-center justify-center active:opacity-90"
            style={{
              backgroundColor: colors.accent,
              opacity: isLoading ? 0.7 : 1,
              elevation: 4,
              shadowColor: colors.accent,
              shadowOpacity: 0.3,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 4 },
            }}
          >
            {isLoading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text className="text-white font-extrabold text-[18px] mr-2">
                  {authMethod === 'phone'
                    ? otpSent
                      ? 'Verify & Log In'
                      : 'Send OTP'
                    : 'Log In'}
                </Text>
                <Feather name="arrow-right" size={20} color="#FFFFFF" />
              </>
            )}
          </Pressable>

          {/* SIGN UP */}
          <View className="flex-row items-center justify-center mt-6 mb-8">
            <Text className="text-[14px]" style={{ color: colors.muted }}>
              New to BookMyStyle?{' '}
            </Text>
            <Pressable onPress={() => router.push('/register')}>
              <Text className="font-extrabold text-[14px] underline" style={{ color: colors.text }}>
                Create an account
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
