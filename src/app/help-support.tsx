import { useState } from 'react';
import {
  Text,
  View,
  ScrollView,
  Pressable,
  TextInput,
  Linking,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
} from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/context/ThemeContext';
import * as Haptics from 'expo-haptics';

const FAQS = [
  {
    question: 'How do I cancel or reschedule an appointment?',
    answer: 'Go to your Bookings tab, tap on the upcoming appointment pass, and select "Cancel Appointment". You can then book a new time slot anytime.',
  },
  {
    question: 'When and how do I pay for my haircut?',
    answer: 'BookMyStyle uses a "Pay at Shop" model. You reserve your slot for free on the app and pay directly at the salon after your service via Cash, UPI, or Card.',
  },
  {
    question: 'How do I contact my assigned master barber?',
    answer: 'On your booking ticket pass, you can find the direct phone dialer button to call your barber or salon before your visit.',
  },
  {
    question: 'What is BookMyStyle’s cancellation policy?',
    answer: 'Cancellations are 100% free up to 2 hours before your reserved time slot.',
  },
];

export default function HelpSupportScreen() {
  const { isDarkMode } = useTheme();

  const colors = {
    background: isDarkMode ? '#09090B' : '#FCF8F7',
    card: isDarkMode ? '#18181B' : '#FFFFFF',
    soft: isDarkMode ? '#232326' : '#F6F1F1',
    text: isDarkMode ? '#FAFAFA' : '#242124',
    muted: isDarkMode ? '#A1A1AA' : '#777276',
    placeholder: isDarkMode ? '#52525B' : '#A8A2A5',
    border: isDarkMode ? '#27272A' : '#F0EAEA',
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

  const [expandedFaqIndex, setExpandedFaqIndex] = useState<number | null>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketSubmitted, setTicketSubmitted] = useState(false);

  const toggleFaq = (index: number) => {
    setExpandedFaqIndex(expandedFaqIndex === index ? null : index);
  };

  const handleCallSupport = () => {
    Linking.openURL('tel:+919876543210').catch(() => {});
  };

  const handleEmailSupport = () => {
    Linking.openURL('mailto:support@bookmystyle.com').catch(() => {});
  };

  const handleSubmitTicket = async () => {
    Keyboard.dismiss();
    if (!ticketMessage.trim()) return;

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {}

    setTicketSubmitted(true);
    setTimeout(() => {
      setTicketSubject('');
      setTicketMessage('');
      setTicketSubmitted(false);
    }, 3000);
  };

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  const filteredFaqs = FAQS.filter(
    (faq) =>
      faq.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
      faq.answer.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <SafeAreaView
      className="flex-1"
      edges={['top', 'bottom']}
      style={{ backgroundColor: colors.background }}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1"
      >
        {/* HEADER */}
        <View className="flex-row items-center px-4 py-2">
          <Pressable
            onPress={handleBack}
            className="h-12 w-12 rounded-full items-center justify-center"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Feather name="arrow-left" size={20} color={colors.text} />
          </Pressable>

          <View className="flex-1 items-center pr-12">
            <Text className="font-extrabold text-[18px]" style={{ color: colors.text }}>
              Help & Support
            </Text>
            <Text className="text-[12px]" style={{ color: colors.muted }}>
              24/7 Assistance
            </Text>
          </View>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* HERO BANNER */}
          <View
            className="rounded-[32px] p-6 mb-6 mt-4 relative overflow-hidden"
            style={{ backgroundColor: colors.accent }}
          >
            <View
              className="absolute rounded-full"
              style={{ right: -30, bottom: -40, width: 170, height: 170, backgroundColor: 'rgba(255,255,255,0.1)' }}
            />
            <Text className="text-white font-black text-[24px] mb-4">
              How can we help you today?
            </Text>

            {/* Search Input */}
            <View
              className="flex-row items-center rounded-2xl px-4"
              style={{ backgroundColor: 'rgba(255,255,255,0.2)', height: 50 }}
            >
              <Feather name="search" size={16} color="#FFFFFF" />
              <TextInput
                placeholder="Search FAQs, bookings, policies..."
                placeholderTextColor="rgba(255,255,255,0.7)"
                value={searchQuery}
                onChangeText={setSearchQuery}
                className="flex-1 ml-3 text-[14px] font-semibold text-white"
              />
            </View>
          </View>

          {/* QUICK CONTACT CHANNELS */}
          <Text className="font-extrabold text-[16px] mb-3 ml-1" style={{ color: colors.text }}>
            Contact Channels
          </Text>
          <View className="flex-row gap-3 mb-6">
            <Pressable
              onPress={handleCallSupport}
              className="flex-1 rounded-[24px] p-4 items-center justify-center active:opacity-90"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <View
                className="h-11 w-11 rounded-full items-center justify-center mb-2"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="phone-call" size={18} color={colors.accent} />
              </View>
              <Text className="font-extrabold text-[13px]" style={{ color: colors.text }}>
                Call Support
              </Text>
              <Text className="text-[11px] mt-0.5" style={{ color: colors.muted }}>
                +91 98765 43210
              </Text>
            </Pressable>

            <Pressable
              onPress={handleEmailSupport}
              className="flex-1 rounded-[24px] p-4 items-center justify-center active:opacity-90"
              style={{ backgroundColor: colors.card, ...cardShadow }}
            >
              <View
                className="h-11 w-11 rounded-full items-center justify-center mb-2"
                style={{ backgroundColor: colors.soft }}
              >
                <Feather name="mail" size={18} color={colors.text} />
              </View>
              <Text className="font-extrabold text-[13px]" style={{ color: colors.text }}>
                Email Us
              </Text>
              <Text className="text-[11px] mt-0.5" style={{ color: colors.muted }}>
                24h Response
              </Text>
            </Pressable>
          </View>

          {/* FREQUENTLY ASKED QUESTIONS */}
          <Text className="font-extrabold text-[16px] mb-3 ml-1" style={{ color: colors.text }}>
            Frequently Asked Questions
          </Text>
          <View className="mb-6">
            {filteredFaqs.map((faq, index) => {
              const isExpanded = expandedFaqIndex === index;
              return (
                <Pressable
                  key={index}
                  onPress={() => toggleFaq(index)}
                  className="rounded-[24px] p-5 mb-3"
                  style={{ backgroundColor: colors.card, ...cardShadow }}
                >
                  <View className="flex-row items-center justify-between">
                    <Text className="font-extrabold text-[14px] flex-1 mr-3" style={{ color: colors.text }}>
                      {faq.question}
                    </Text>
                    <Feather name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
                  </View>
                  {isExpanded && (
                    <Text className="text-[13px] mt-3 pt-3 leading-[20px]" style={{ color: colors.muted, borderTopWidth: 1, borderTopColor: colors.border }}>
                      {faq.answer}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>

          {/* SUBMIT A TICKET FORM */}
          <View
            className="rounded-[28px] p-5 mb-4"
            style={{ backgroundColor: colors.card, ...cardShadow }}
          >
            <Text className="font-extrabold text-[18px] mb-4" style={{ color: colors.text }}>
              Send a Support Message
            </Text>

            {ticketSubmitted ? (
              <View
                className="rounded-2xl p-4 items-center my-2"
                style={{ backgroundColor: colors.pink }}
              >
                <Feather name="check-circle" size={24} color={colors.accent} style={{ marginBottom: 8 }} />
                <Text className="font-extrabold text-[13px] text-center" style={{ color: colors.accent }}>
                  Support message received! Our team will respond shortly.
                </Text>
              </View>
            ) : (
              <>
                <Text className="text-[12px] font-bold mb-2 ml-1" style={{ color: colors.muted }}>
                  SUBJECT / ISSUE
                </Text>
                <TextInput
                  placeholder="e.g. Appointment Reschedule Assistance"
                  placeholderTextColor={colors.placeholder}
                  value={ticketSubject}
                  onChangeText={setTicketSubject}
                  className="rounded-2xl px-4 mb-4 text-[14px] font-semibold"
                  style={{ backgroundColor: colors.soft, color: colors.text, height: 50 }}
                />

                <Text className="text-[12px] font-bold mb-2 ml-1" style={{ color: colors.muted }}>
                  MESSAGE
                </Text>
                <TextInput
                  placeholder="Describe your question or issue in detail..."
                  placeholderTextColor={colors.placeholder}
                  multiline
                  numberOfLines={4}
                  value={ticketMessage}
                  onChangeText={setTicketMessage}
                  className="rounded-2xl px-4 py-3 mb-5 text-[14px] font-semibold"
                  style={{ backgroundColor: colors.soft, color: colors.text, textAlignVertical: 'top', height: 90 }}
                />

                <Pressable
                  onPress={handleSubmitTicket}
                  className="rounded-full py-4 items-center justify-center flex-row active:opacity-90"
                  style={{ backgroundColor: colors.accent, ...cardShadow }}
                >
                  <Text className="text-white font-extrabold text-[14px] mr-2">
                    Send Support Message
                  </Text>
                  <Feather name="send" size={16} color="#FFFFFF" />
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
