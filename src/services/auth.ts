import { supabase } from '@/lib/supabase';
import { UserProfile, UserRole } from '@/types';
import { resendService } from '@/services/resend';

const formatPhoneE164 = (rawPhone: string): string => {
  let cleaned = String(rawPhone || '').trim().replace(/[^\d+]/g, '');
  if (cleaned.startsWith('+91')) {
    cleaned = cleaned.slice(3);
  } else if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.slice(2);
  }
  const digits = cleaned.replace(/\D/g, '').slice(-10);
  return `+91${digits}`;
};

/**
 * Supabase Authentication & Authorization Service
 */
export const authService = {
  /**
   * Sign Up user with email & password and record profile role and phone in database
   */
  async signUp(
    email: string,
    password: string,
    fullName: string,
    role: UserRole,
    phone?: string,
    gender?: string
  ) {
    try {
      const cleanPhone = phone ? phone.replace(/[^\d]/g, '') : '';

      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            role,
            phone: cleanPhone,
            gender,
          },
        },
      });

      if (error) return { user: null, error: error.message };

      if (data.user) {
        try {
          // Record profile in profiles table with phone & gender
          await supabase.from('profiles').upsert({
            id: data.user.id,
            full_name: fullName,
            email,
            role,
            phone: cleanPhone,
            gender,
          });
        } catch (e) {
          if (__DEV__) {
            console.log('Profile upsert note:', e);
          }
        }
      }

      return { user: data.user, error: null };
    } catch (err: any) {
      return {
        user: null,
        error: err?.message || 'Unable to connect to server. Please check your internet connection.',
      };
    }
  },

  /**
   * Sign In with phone number or email & password
   */
  async signIn(identifier: string, password: string) {
    try {
      const input = identifier.trim();
      let candidates: string[] = [];

      if (input.includes('@')) {
        candidates = [input.toLowerCase()];
      } else {
        const cleanPhone = input.replace(/[^\d]/g, '');

        // 1. Try finding registered email in profiles table
        try {
          const { data: profile } = await supabase
            .from('profiles')
            .select('email')
            .or(`phone.eq.${cleanPhone},phone.eq.+91${cleanPhone},phone.eq.${input}`)
            .maybeSingle();
          if (profile?.email) candidates.push(profile.email.toLowerCase());
        } catch {}

        // 2. Try finding registered email in barbers table
        try {
          const { data: barber } = await supabase
            .from('barbers')
            .select('email')
            .or(`phone.eq.${cleanPhone},phone.eq.+91${cleanPhone},phone.eq.${input}`)
            .maybeSingle();
          if (barber?.email) candidates.push(barber.email.toLowerCase());
        } catch {}

        // 3. Fallback synthetic email
        if (cleanPhone) {
          candidates.push(`${cleanPhone}@bookmystyle.com`);
        }
        candidates.push(input);
      }

      // Deduplicate candidates
      candidates = Array.from(new Set(candidates));

      let lastError: string | null = null;
      let sessionData: any = null;

      for (const emailToTry of candidates) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: emailToTry,
          password,
        });

        if (!error && data?.session) {
          sessionData = data;
          break;
        } else if (error) {
          lastError = error.message;
        }
      }

      if (!sessionData) {
        return {
          session: null,
          profile: null,
          error: lastError || 'Invalid credentials. Please check your details and try again.',
        };
      }

      // Fetch profile & verify true role across barbers and shops tables
      let profile = null;
      try {
        const { data: userProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', sessionData.user.id)
          .maybeSingle();
        profile = userProfile;
      } catch (e) {}

      let resolvedRole: UserRole = profile?.role || sessionData.user.user_metadata?.role || 'customer';

      try {
        const { data: barberRows } = await supabase
          .from('barbers')
          .select('id')
          .eq('user_id', sessionData.user.id)
          .limit(1);
        if (barberRows && barberRows.length > 0) {
          resolvedRole = 'barber';
        }
      } catch {}

      try {
        const { data: shopRows } = await supabase
          .from('shops')
          .select('id')
          .eq('owner_id', sessionData.user.id)
          .limit(1);
        if (shopRows && shopRows.length > 0) {
          resolvedRole = 'owner';
        }
      } catch {}

      if (profile) {
        profile.role = resolvedRole;
      } else {
        profile = {
          id: sessionData.user.id,
          full_name: sessionData.user.user_metadata?.full_name || sessionData.user.email?.split('@')[0] || 'User',
          email: sessionData.user.email || '',
          role: resolvedRole,
        };
      }

      return { session: sessionData.session, profile, error: null };
    } catch (err: any) {
      return {
        session: null,
        profile: null,
        error: err?.message || 'Unable to connect to server. Please check your internet connection.',
      };
    }
  },

  /**
   * Get current authenticated user profile
   */
  async getCurrentProfile(): Promise<UserProfile | null> {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;

      let profile = null;
      try {
        const { data: userProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();
        profile = userProfile;
      } catch (e) {}

      if (profile) {
        return {
          id: profile.id,
          fullName: profile.full_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
          email: profile.email || user.email || '',
          phone: profile.phone || user.user_metadata?.phone,
          role: profile.role || user.user_metadata?.role || 'customer',
        };
      }

      return {
        id: user.id,
        fullName: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
        email: user.email || '',
        role: user.user_metadata?.role || 'customer',
      };
    } catch (err) {
      return null;
    }
  },

  /**
   * Send 6-digit SMS OTP verification code to mobile phone number via Supabase & Twilio
   */
  async sendOtp(phone: string): Promise<{ success: boolean; error: string | null }> {
    try {
      const phoneWithCode = formatPhoneE164(phone);
      console.log('[Phone Auth] Sending OTP to E.164 format:', phoneWithCode);

      const { error } = await supabase.auth.signInWithOtp({
        phone: phoneWithCode,
      });

      if (error) return { success: false, error: error.message };
      return { success: true, error: null };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to send SMS OTP code' };
    }
  },

  /**
   * Verify 6-digit SMS OTP code typed by user via Supabase & Twilio
   */
  async verifyOtp(phone: string, token: string): Promise<{ session: any; profile: any; error: string | null }> {
    try {
      const phoneWithCode = formatPhoneE164(phone);
      const cleanToken = token.trim();

      const { data, error } = await supabase.auth.verifyOtp({
        phone: phoneWithCode,
        token: cleanToken,
        type: 'sms',
      });

      if (error || !data.session) {
        return { session: null, profile: null, error: error?.message || 'Invalid or expired OTP code.' };
      }

      let profile = null;
      try {
        const { data: userProfile } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', data.session.user.id)
          .maybeSingle();
        profile = userProfile;
      } catch (e) {}

      return { session: data.session, profile, error: null };
    } catch (err: any) {
      return { session: null, profile: null, error: err?.message || 'Verification failed.' };
    }
  },

  /**
   * Sign Out
   */
  async signOut() {
    try {
      await supabase.auth.signOut();
    } catch (e) {}
  },
};
