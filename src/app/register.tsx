import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { authService } from '@/services/auth';

type Gender = 'Male' | 'Female' | 'Non-binary' | 'Prefer not to say';
type FieldErrors = {
  name?: boolean;
  phone?: boolean;
  email?: boolean;
  password?: boolean;
};

const GENDERS: Gender[] = ['Male', 'Female', 'Non-binary', 'Prefer not to say'];
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isValidPhone = (v: string) => v.replace(/\D/g, '').length >= 10;
const isValidName = (v: string) => v.trim().length >= 2;

export default function RegisterScreen() {
  const { isDarkMode } = useTheme();
  const { setUser } = useAuth();

  const colors = {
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

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<Gender>('Male');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const otpInputRef = useRef<any>(null);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const getPasswordStrength = (pass: string) => {
    if (!pass) return { score: 0, label: '', color: colors.border };
    if (pass.length < 6) return { score: 1, label: 'Weak', color: '#F43F5E' };
    if (pass.length < 8 || !/\d/.test(pass))
      return { score: 2, label: 'Moderate', color: '#F59E0B' };
    return { score: 3, label: 'Strong', color: '#10B981' };
  };

  const strength = getPasswordStrength(password);

  const haptic = async (type: Haptics.NotificationFeedbackType) => {
    try {
      await Haptics.notificationAsync(type);
    } catch {}
  };

  const clearError = (key: keyof FieldErrors) => {
    setFieldErrors((prev) => ({ ...prev, [key]: false }));
    setErrorMessage(null);
  };

  const handleRegister = async () => {
    setErrorMessage(null);
    const newErrors: FieldErrors = {};

    if (!isValidName(name)) newErrors.name = true;
    if (!isValidPhone(phone)) newErrors.phone = true;
    if (!email.trim() || !isEmail(email.trim())) newErrors.email = true;
    if (!password.trim()) newErrors.password = true;

    if (Object.keys(newErrors).length > 0) {
      setFieldErrors(newErrors);
      setErrorMessage(
        newErrors.name
          ? 'Name must be at least 2 characters.'
          : newErrors.phone
          ? 'Enter a valid 10-digit mobile number.'
          : newErrors.email
          ? 'Enter a valid email address.'
          : 'Please fill in all required fields marked in red.'
      );
      haptic(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (strength.score < 2) {
      setFieldErrors({ password: true });
      setErrorMessage('Password must be Moderate (yellow) or Strong (green) to continue.');
      haptic(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (!otpVerified) {
      setErrorMessage('Please verify your phone number with OTP before continuing.');
      haptic(Haptics.NotificationFeedbackType.Error);
      return;
    }

    setIsLoading(true);

    // Register customer account in Supabase Auth & Database Profiles
    const { user: registeredUser, error } = await authService.signUp(
      email.trim(),
      password,
      name.trim(),
      'customer',
      phone.trim(),
      gender
    );

    setIsLoading(false);

    if (error) {
      setErrorMessage(error);
      haptic(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (registeredUser) {
      setUser({
        id: registeredUser.id,
        fullName: name.trim(),
        email: email.trim(),
        role: 'customer',
        phone: phone.trim(),
      });
    }

    haptic(Haptics.NotificationFeedbackType.Success);
    router.replace('/(tabs)');
  };

  const Field = ({
    label,
    hint,
    icon,
    error,
    right,
    ...inputProps
  }: {
    label: string;
    hint?: string;
    icon: keyof typeof Feather.glyphMap;
    error?: boolean;
    right?: React.ReactNode;
  } & React.ComponentProps<typeof TextInput>) => (
    <View className="mb-4">
      <Text
        className="text-[11px] tracking-wider font-bold"
        style={{ color: colors.muted }}
      >
        {label}
      </Text>
      {hint ? (
        <Text className="text-[11px] mt-0.5" style={{ color: colors.muted }}>
          {hint}
        </Text>
      ) : null}
      <View
        className="flex-row items-center rounded-xl px-3 mt-2"
        style={{
          backgroundColor: colors.soft,
          height: 48,
          borderWidth: 1.5,
          borderColor: error ? colors.accent : 'transparent',
        }}
      >
        <Feather name={icon} size={18} color={error ? colors.accent : colors.muted} />
        <TextInput
          placeholderTextColor={colors.placeholder}
          className="flex-1 ml-3 text-[15px] font-semibold p-0"
          style={{ color: colors.text }}
          {...inputProps}
        />
        {right}
      </View>
    </View>
  );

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
            onPress={() => router.back()}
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
            Create your client account
          </Text>
          <Text className="text-[15px] leading-[22px]" style={{ color: colors.muted }}>
            Book cuts, manage appointments, and discover top-rated barbers in
            seconds.
          </Text>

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

          {/* FORM CARD */}
          <View
            className="rounded-2xl p-4 pb-2 mt-5"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            {Field({
              label: 'FULL NAME',
              icon: 'user',
              placeholder: 'e.g. Alex Morgan',
              value: name,
              error: fieldErrors.name,
              autoCapitalize: 'words',
              onChangeText: (t) => {
                clearError('name');
                setName(t);
              },
            })}

            {Field({
              label: 'PHONE NUMBER',
              hint: 'For SMS reminders & verification',
              icon: 'phone',
              placeholder: '98765 43210',
              keyboardType: 'phone-pad',
              value: phone,
              error: fieldErrors.phone,
              onChangeText: (t) => {
                clearError('phone');
                setPhone(t);
                setOtpVerified(false);
              },
              right: otpVerified ? (
                <View className="flex-row items-center">
                  <Feather name="check-circle" size={18} color="#10B981" />
                  <Text className="text-[12px] font-bold text-emerald-600 ml-1">Verified</Text>
                </View>
              ) : (
                <Pressable
                  onPress={async () => {
                    if (!isValidPhone(phone)) {
                      setFieldErrors((p) => ({ ...p, phone: true }));
                      setErrorMessage('Enter a valid 10-digit mobile number first.');
                      return;
                    }
                    setSendingOtp(true);
                    const { error } = await authService.sendOtp(phone.trim());
                    setSendingOtp(false);
                    if (error) {
                      setErrorMessage(error);
                    } else {
                      setOtpSent(true);
                      haptic(Haptics.NotificationFeedbackType.Success);
                    }
                  }}
                  disabled={sendingOtp}
                  className="rounded-full px-3.5 py-1.5"
                  style={{ backgroundColor: colors.accent }}
                >
                  <Text className="text-white font-bold text-[11px]">
                    {sendingOtp ? 'Sending...' : otpSent ? 'Resend' : 'Send OTP'}
                  </Text>
                </Pressable>
              ),
            })}

            {otpSent && !otpVerified ? (
              <View className="mb-4 pt-2 px-1">
                <Text className="text-[11px] font-bold mb-2 ml-1" style={{ color: colors.muted }}>
                  ENTER 6-DIGIT OTP CODE
                </Text>

                <View className="relative items-center mb-3">
                  <TextInput
                    ref={otpInputRef}
                    value={otpCode}
                    onChangeText={async (text) => {
                      const clean = text.replace(/[^\d]/g, '').slice(0, 6);
                      setOtpCode(clean);
                      if (clean.length === 6) {
                        setIsLoading(true);
                        const { session, error } = await authService.verifyOtp(phone.trim(), clean);
                        setIsLoading(false);
                        if (error || !session) {
                          setErrorMessage(error || 'Invalid OTP code.');
                          haptic(Haptics.NotificationFeedbackType.Error);
                        } else {
                          setOtpVerified(true);
                          setErrorMessage(null);
                          haptic(Haptics.NotificationFeedbackType.Success);
                          setTimeout(() => {
                            handleRegister();
                          }, 150);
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

            {Field({
              label: 'EMAIL ADDRESS',
              icon: 'mail',
              placeholder: 'alex.morgan@example.com',
              keyboardType: 'email-address',
              autoCapitalize: 'none',
              autoCorrect: false,
              value: email,
              error: fieldErrors.email,
              onChangeText: (t) => {
                clearError('email');
                setEmail(t);
              },
            })}

            {/* GENDER */}
            <View className="mb-4">
              <Text
                className="text-[11px] tracking-wider font-bold"
                style={{ color: colors.muted }}
              >
                GENDER
              </Text>
              <Text className="text-[11px] mt-0.5 mb-2.5" style={{ color: colors.muted }}>
                Helps tailor haircut recommendations & specialties
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {GENDERS.map((g) => {
                  const on = gender === g;
                  return (
                    <Pressable
                      key={g}
                      onPress={() => setGender(g)}
                      className="flex-row items-center rounded-full px-4 py-2.5"
                      style={{ backgroundColor: on ? colors.dark : colors.soft }}
                    >
                      {on ? (
                        <Feather
                          name="check"
                          size={13}
                          color={colors.onDark}
                          style={{ marginRight: 5 }}
                        />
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
            </View>

            {/* PASSWORD */}
            {Field({
              label: 'CREATE PASSWORD',
              icon: 'lock',
              placeholder: 'At least 8 characters',
              secureTextEntry: !showPassword,
              autoCapitalize: 'none',
              autoCorrect: false,
              value: password,
              error: fieldErrors.password,
              onChangeText: (t) => {
                clearError('password');
                setPassword(t);
              },
              right: (
                <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={10}>
                  <Feather
                    name={showPassword ? 'eye-off' : 'eye'}
                    size={19}
                    color={colors.muted}
                  />
                </Pressable>
              ),
            })}

            {/* STRENGTH METER */}
            <View className="-mt-2 mb-3">
              <View className="flex-row gap-1.5">
                {[1, 2, 3].map((i) => (
                  <View
                    key={i}
                    className="flex-1 h-1.5 rounded-full"
                    style={{
                      backgroundColor: strength.score >= i ? strength.color : colors.border,
                    }}
                  />
                ))}
              </View>
              <Text
                className="text-[11px] font-bold mt-1.5"
                style={{ color: strength.score ? strength.color : colors.muted }}
              >
                {strength.label || 'Use 8+ characters with a number'}
              </Text>
            </View>
          </View>

          {/* TERMS */}
          <Text
            className="text-[11px] text-center leading-[16px] px-2 mt-5 mb-5"
            style={{ color: colors.muted }}
          >
            By selecting{' '}
            <Text className="font-bold" style={{ color: colors.text }}>
              Agree and continue
            </Text>
            , you agree to BookMyStyle's{' '}
            <Text className="underline" style={{ color: colors.text }}>
              Terms of Service
            </Text>{' '}
            and acknowledge the{' '}
            <Text className="underline" style={{ color: colors.text }}>
              Privacy Policy
            </Text>
            .
          </Text>

          {/* PRIMARY CTA */}
          <Pressable
            onPress={handleRegister}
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
                <Text className="text-white font-extrabold text-[17px] mr-2">
                  Agree and continue
                </Text>
                <Feather name="arrow-right" size={19} color="#FFFFFF" />
              </>
            )}
          </Pressable>

          {/* FOOTER */}
          <View className="flex-row items-center justify-center mt-6 mb-8">
            <Text className="text-[14px]" style={{ color: colors.muted }}>
              Already have an account?{' '}
            </Text>
            <Pressable onPress={() => router.push('/login')}>
              <Text className="font-extrabold text-[14px] underline" style={{ color: colors.text }}>
                Log in
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}