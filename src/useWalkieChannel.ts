import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import * as Location from 'expo-location';
import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { connDiag, supabase } from './supabase';
import { colorFor, randomId } from './colors';
import { startBackgroundMode } from './backgroundLocation';
import type { Member, VoicePayload } from './types';

type Status = 'connecting' | 'online' | 'offline';

type Options = { me: { id: string; name: string }; channelCode: string };

/**
 * Satu "channel" walkie-talkie:
 * - Presence  -> siapa yang online + lokasi terakhir masing-masing.
 * - Broadcast -> pesan suara (rekaman pendek, base64) ke semua anggota lain.
 */
export function useWalkieChannel({ me, channelCode }: Options) {
  const [status, setStatus] = useState<Status>('connecting');
  // Siapa yang online (dari presence) dan lokasi terakhir tiap anggota (dari broadcast 'loc').
  const [online, setOnline] = useState<Record<string, string>>({});
  const [locs, setLocs] = useState<Record<string, { lat: number; lng: number; updatedAt: number }>>({});
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const locRef = useRef<{ lat: number; lng: number } | null>(null);
  const queueRef = useRef<VoicePayload[]>([]);
  const statusRef = useRef<Status>('connecting');
  const lastSent = useRef<{ lat: number; lng: number; at: number } | null>(null);

  /**
   * Kirim lokasi saya lewat broadcast (BUKAN presence.track: server memutus klien yang
   * terlalu sering memanggil track — "Client presence rate limit exceeded").
   * Dibatasi: maks 1x/5 detik dan hanya jika bergeser >10 m, plus kirim ulang tiap 30 detik.
   */
  const sendLocation = useCallback(
    (force = false) => {
      const loc = locRef.current;
      const ch = channelRef.current;
      if (!loc || !ch || statusRef.current !== 'online') return;
      const now = Date.now();
      const prev = lastSent.current;
      if (!force && prev) {
        const since = now - prev.at;
        const moved = distanceM(prev, loc);
        if (since < 5000) return;
        if (moved < 10 && since < 30_000) return;
      }
      lastSent.current = { ...loc, at: now };
      ch.send({ type: 'broadcast', event: 'loc', payload: { id: me.id, lat: loc.lat, lng: loc.lng, at: now } });
    },
    [me.id],
  );

  const playingRef = useRef(false);

  // ---------- Pemutaran suara masuk (antrean, satu per satu) ----------
  const playNext = useCallback(() => {
    const next = queueRef.current.shift();
    if (!next) {
      playingRef.current = false;
      setSpeaking(null);
      return;
    }
    playingRef.current = true;
    setSpeaking(next.name);
    try {
      const file = new File(Paths.cache, `rx-${next.id}${next.ext}`);
      if (file.exists) file.delete();
      file.writeSync(next.b64, { encoding: 'base64' });
      const player = createAudioPlayer(file.uri, { keepAudioSessionActive: true });
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        sub.remove();
        player.remove();
        try { file.delete(); } catch {}
        playNext();
      };
      const sub = player.addListener('playbackStatusUpdate', (s) => {
        if (s.didJustFinish) finish();
      });
      // Pengaman: kalau event selesai tidak datang.
      setTimeout(finish, next.durationMs + 3000);
      player.play();
    } catch (e) {
      console.warn('Gagal memutar suara', e);
      playNext();
    }
  }, []);

  const enqueueVoice = useCallback(
    (p: VoicePayload) => {
      queueRef.current.push(p);
      if (!playingRef.current) playNext();
    },
    [playNext],
  );

  // ---------- Koneksi realtime (dengan sambung-ulang otomatis) ----------
  // Naikkan angka ini untuk memaksa membuat channel baru (sambung ulang).
  const [attempt, setAttempt] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failures = useRef(0);
  const updateStatus = (s: Status) => {
    statusRef.current = s;
    setStatus(s);
  };

  const reconnectNow = useCallback(() => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    setAttempt((a) => a + 1);
  }, []);

  useEffect(() => {
    updateStatus('connecting');
    setLastError(null);
    let disposed = false;
    const channel = supabase.channel(`walkie:${channelCode.toLowerCase()}`, {
      config: { broadcast: { self: false }, presence: { key: me.id } },
    });
    channelRef.current = channel;

    const scheduleRetry = () => {
      if (disposed || retryTimer.current) return;
      failures.current += 1;
      // 2s, 4s, 8s, ... maksimal 30s
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures.current, 5));
      retryTimer.current = setTimeout(() => {
        retryTimer.current = null;
        if (!disposed) setAttempt((a) => a + 1);
      }, delay);
    };

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<{ name: string }>();
        const next: Record<string, string> = {};
        for (const [id, metas] of Object.entries(state)) next[id] = metas[metas.length - 1]?.name ?? '?';
        setOnline(next);
      })
      // Ada anggota baru: kirim lokasi saya sekali supaya dia langsung melihat posisi saya.
      .on('presence', { event: 'join' }, ({ key }) => {
        if (key !== me.id) setTimeout(() => sendLocation(true), 500 + Math.random() * 1500);
      })
      .on('broadcast', { event: 'loc' }, ({ payload }) => {
        const p = payload as { id: string; lat: number; lng: number; at: number };
        if (!p?.id || typeof p.lat !== 'number') return;
        setLocs((prev) => ({ ...prev, [p.id]: { lat: p.lat, lng: p.lng, updatedAt: p.at } }));
      })
      .on('broadcast', { event: 'voice' }, ({ payload }) => enqueueVoice(payload as VoicePayload))
      .subscribe(async (s, err) => {
        if (disposed) return;
        if (s === 'SUBSCRIBED') {
          failures.current = 0;
          updateStatus('online');
          setLastError(null);
          // Presence hanya untuk "siapa yang online" — cukup sekali saat masuk.
          await channel.track({ name: me.name });
          sendLocation(true);
        } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
          updateStatus('offline');
          setLastError(
            [err?.message ? `${s}: ${err.message}` : s, connDiag.heartbeat && `hb ${connDiag.heartbeat}`, connDiag.log]
              .filter(Boolean)
              .join(' · '),
          );
          scheduleRetry();
        }
      });

    return () => {
      disposed = true;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = null;
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [channelCode, me.id, me.name, enqueueVoice, sendLocation, attempt]);

  // Kirim ulang lokasi berkala (tiap 30 detik) walaupun tidak bergerak.
  useEffect(() => {
    const t = setInterval(() => sendLocation(), 30_000);
    return () => clearInterval(t);
  }, [sendLocation]);

  const members: Member[] = useMemo(
    () =>
      Object.entries(online).map(([id, name]) => {
        const l = id === me.id ? locRef.current && { ...locRef.current, updatedAt: Date.now() } : locs[id];
        return { id, name, color: colorFor(id), lat: l?.lat, lng: l?.lng, updatedAt: l?.updatedAt };
      }),
    [online, locs, me.id],
  );

  // Saat aplikasi kembali dibuka, langsung sambung ulang kalau sedang terputus.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && statusRef.current !== 'online') reconnectNow();
    });
    return () => sub.remove();
  }, [reconnectNow]);

  // Pengaman: kalau status "terputus" bertahan, coba lagi berkala (misalnya setelah sinyal kembali).
  useEffect(() => {
    const t = setInterval(() => {
      if (statusRef.current === 'offline' && !retryTimer.current) reconnectNow();
    }, 15_000);
    return () => clearInterval(t);
  }, [reconnectNow]);

  // ---------- Lokasi saya (dibagikan lewat broadcast 'loc') + mode background ----------
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setLocationError('Izin lokasi ditolak. Aktifkan di pengaturan HP.');
        return;
      }
      const s = await startBackgroundMode(channelCode, (loc) => {
        locRef.current = loc;
        setMyLocation(loc);
        sendLocation();
      });
      if (cancelled) s();
      else stop = s;
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [channelCode, sendLocation]);

  // ---------- Kirim suara ----------
  const sendVoice = useCallback(
    async (fileUri: string, durationMs: number) => {
      const file = new File(fileUri);
      const b64 = await file.base64();
      const ext = fileUri.slice(fileUri.lastIndexOf('.')) || '.m4a';
      const payload: VoicePayload = { id: randomId(), from: me.id, name: me.name, ext, b64, durationMs };
      const res = await channelRef.current?.send({ type: 'broadcast', event: 'voice', payload });
      try { file.delete(); } catch {}
      return res === 'ok';
    },
    [me.id, me.name],
  );

  return { status, members, myLocation, speaking, locationError, lastError, sendVoice, reconnectNow };
}

/** Jarak kira-kira dalam meter (cukup akurat untuk jarak pendek). */
function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const x = toRad(b.lng - a.lng) * Math.cos(toRad((a.lat + b.lat) / 2));
  const y = toRad(b.lat - a.lat);
  return Math.sqrt(x * x + y * y) * R;
}
