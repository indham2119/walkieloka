import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const isConfigured = url.startsWith('https://') && key.length > 20;

/** Catatan diagnosis koneksi, ditampilkan di layar saat status "Terputus". */
export const connDiag = { heartbeat: '', log: '' };

// Kita hanya memakai Supabase Realtime (broadcast + presence), tanpa login & tanpa tabel.
export const supabase = createClient(
  isConfigured ? url : 'https://placeholder.supabase.co',
  isConfigured ? key : 'placeholder-key-placeholder',
  {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: {
      params: { eventsPerSecond: 10 },
      // Protokol JSON murni (1.0.0) — lebih aman untuk WebSocket Android daripada frame biner 2.0.0.
      vsn: '1.0.0',
      // Heartbeat lebih rapat supaya koneksi 4G tidak dianggap "diam" oleh operator.
      heartbeatIntervalMs: 15000,
      timeout: 20000,
      heartbeatCallback: (status, latency) => {
        connDiag.heartbeat = `${status}${latency != null ? ` ${latency}ms` : ''} @${new Date().toLocaleTimeString()}`;
      },
      logger: (kind: string, msg: string) => {
        if (kind === 'error' || /close|error|timeout/i.test(msg)) {
          connDiag.log = `${kind}: ${msg}`.slice(0, 120);
        }
      },
    },
  },
);
