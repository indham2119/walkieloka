import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const isConfigured = url.startsWith('https://') && key.length > 20;

// Kita hanya memakai Supabase Realtime (broadcast + presence), tanpa login & tanpa tabel.
export const supabase = createClient(isConfigured ? url : 'https://placeholder.supabase.co', isConfigured ? key : 'placeholder-key-placeholder', {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 10 } },
});
