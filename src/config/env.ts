export const ENV = {
  SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://akdcmocdvgyooppmwyrt.supabase.co',
  SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '',
  DISABLE_RN_NAV_CHECK: process.env.EXPO_ROUTER_DISABLE_RN_NAVIGATION_CHECK === '1',
};

if (!ENV.SUPABASE_ANON_KEY) {
  console.warn('⚠️ Environment Warning: EXPO_PUBLIC_SUPABASE_ANON_KEY is not configured in .env file.');
}
