import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  Text,
  TextInput,
  View,
  Keyboard,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTheme } from '@/context/ThemeContext';
import { authService } from '@/services/auth';

type OtpModalProps = {
  visible: boolean;
  email?: string;
  phone?: string;
  identifier?: string;
  onClose: () => void;
  onSuccess: (session: any, profile: any) => void;
};

export default function OtpModal({ visible, email, phone, identifier, onClose, onSuccess }: OtpModalProps) {
  const target = identifier || phone || email || '';
  const { isDarkMode } = useTheme();

  const colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F6F1F1',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
    pink: isDarkMode ? '#3A1522' : '#FCE0E6',
    accent: '#BD003D',
  };

  const [otp, setOtp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [timer, setTimer] = useState(60);
  const inputRef = useRef<any>(null);

  useEffect(() => {
    if (!visible) {
      setOtp('');
      setError(null);
      return;
    }

    setTimer(60);
    setTimeout(() => inputRef.current?.focus(), 300);
  }, [visible]);

  useEffect(() => {
    if (!visible || timer <= 0) return;
    const interval = setInterval(() => setTimer((t) => t - 1), 1000);
    return () => clearInterval(interval);
  }, [visible, timer]);

  const handleVerify = async (codeToVerify?: string) => {
    const code = codeToVerify || otp;
    if (code.length < 6 || submitting) return;

    setError(null);
    setSubmitting(true);
    Keyboard.dismiss();

    try {
      const { session, profile, error: verifyError } = await authService.verifyOtp(target, code);

      if (verifyError || !session) {
        setError(verifyError || 'Invalid 6-digit code. Please try again.');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        return;
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onSuccess(session, profile);
    } catch (e: any) {
      setError(e?.message || 'Could not verify code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (timer > 0 || resending) return;
    setResending(true);
    setError(null);

    const { error: resendErr } = await authService.sendOtp(target);
    setResending(false);

    if (resendErr) {
      setError(resendErr);
    } else {
      setTimer(60);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
  };

  const handleChangeText = (text: string) => {
    const clean = text.replace(/[^\d]/g, '').slice(0, 6);
    setOtp(clean);
    setError(null);
    if (clean.length === 6) {
      handleVerify(clean);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end">
        <Pressable onPress={onClose} className="absolute inset-0 bg-black/60" />

        <View
          className="rounded-t-[36px] p-6 pb-12"
          style={{ backgroundColor: colors.card }}
        >
          {/* HANDLE */}
          <View className="items-center mb-4">
            <View className="h-1.5 w-12 rounded-full" style={{ backgroundColor: colors.border }} />
          </View>

          {/* HEADER */}
          <View className="flex-row items-center justify-between mb-2">
            <View className="flex-row items-center">
              <View
                className="h-10 w-10 rounded-2xl items-center justify-center mr-3"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="shield" size={20} color={colors.accent} />
              </View>
              <Text className="font-extrabold text-[20px]" style={{ color: colors.text }}>
                Enter OTP Code
              </Text>
            </View>

            <Pressable onPress={onClose} className="h-9 w-9 rounded-full items-center justify-center" style={{ backgroundColor: colors.soft }}>
              <Feather name="x" size={18} color={colors.text} />
            </Pressable>
          </View>

          <Text className="text-[13px] leading-[20px] mb-6" style={{ color: colors.muted }}>
            We sent a 6-digit verification code to{' '}
            <Text className="font-extrabold" style={{ color: colors.text }}>
              {target}
            </Text>
          </Text>

          {/* ERROR */}
          {error ? (
            <View
              className="flex-row items-center rounded-2xl px-4 py-3 mb-4"
              style={{ backgroundColor: colors.pink }}
            >
              <Feather name="alert-circle" size={16} color={colors.accent} />
              <Text className="flex-1 ml-2 font-bold text-[12px]" style={{ color: colors.accent }}>
                {error}
              </Text>
            </View>
          ) : null}

          {/* OTP INPUT BOXES */}
          <View className="relative items-center mb-6">
            <TextInput
              ref={inputRef}
              value={otp}
              onChangeText={handleChangeText}
              keyboardType="number-pad"
              maxLength={6}
              style={{ position: 'absolute', opacity: 0, width: '100%', height: 60 }}
            />

            <Pressable onPress={() => inputRef.current?.focus()} className="flex-row gap-2.5 justify-center w-full">
              {[0, 1, 2, 3, 4, 5].map((index) => {
                const digit = otp[index] ?? '';
                const focused = otp.length === index || (otp.length === 6 && index === 5);
                return (
                  <View
                    key={index}
                    className="h-14 w-12 rounded-2xl items-center justify-center border-2"
                    style={{
                      backgroundColor: colors.soft,
                      borderColor: focused ? colors.accent : colors.border,
                    }}
                  >
                    <Text className="font-black text-[22px]" style={{ color: colors.text }}>
                      {digit}
                    </Text>
                  </View>
                );
              })}
            </Pressable>
          </View>

          {/* VERIFY BUTTON */}
          <Pressable
            onPress={() => handleVerify()}
            disabled={otp.length < 6 || submitting}
            className="rounded-full py-[18px] items-center justify-center mb-5 active:opacity-90"
            style={{
              backgroundColor: colors.accent,
              opacity: otp.length === 6 && !submitting ? 1 : 0.45,
            }}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text className="text-white font-extrabold text-[15px]">Verify & Continue</Text>
            )}
          </Pressable>

          {/* RESEND TIMER */}
          <View className="flex-row items-center justify-center">
            <Text className="text-[13px]" style={{ color: colors.muted }}>
              Didn't receive the code?{' '}
            </Text>
            <Pressable onPress={handleResend} disabled={timer > 0 || resending}>
              <Text
                className="font-extrabold text-[13px]"
                style={{ color: timer > 0 || resending ? colors.muted : colors.accent }}
              >
                {resending ? 'Sending...' : timer > 0 ? `Resend in ${timer}s` : 'Resend OTP'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
