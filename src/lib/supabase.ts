import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

const ExpoLocalStorage = {
  getItem: (key: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        return Promise.resolve(window.localStorage.getItem(key));
      } catch (e) {
        return Promise.resolve(null);
      }
    }
    return AsyncStorage.getItem(key);
  },
  setItem: (key: string, value: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(key, value);
      } catch (e) {}
      return Promise.resolve();
    }
    return AsyncStorage.setItem(key, value);
  },
  removeItem: (key: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.removeItem(key);
      } catch (e) {}
      return Promise.resolve();
    }
    return AsyncStorage.removeItem(key);
  },
};

// Safe fetch interceptor to catch native network connection loss exceptions cleanly
const safeFetch: typeof fetch = async (url, options) => {
  try {
    return await fetch(url, options);
  } catch (err: any) {
    if (__DEV__) {
      console.log('Network connection note:', err?.message || 'Offline');
    }
    return new Response(
      JSON.stringify({
        error: 'network_error',
        error_description: 'Network connection lost. Please check your internet connection.',
        message: 'Network connection lost. Please check your internet connection.',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: ExpoLocalStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: {
    fetch: safeFetch,
  },
});
