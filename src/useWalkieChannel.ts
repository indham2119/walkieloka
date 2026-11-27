import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [members, setMembers] = useState<Member[]>([]);
  const [myLocation, setMyLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const locRef = useRef<{ lat: number; lng: number } | null>(null);
  const queueRef = useRef<VoicePayload[]>([]);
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
  const statusRef = useRef<Status>('connecting');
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
        const state = channel.presenceState<{ name: string; lat?: number; lng?: number; updatedAt?: number }>();
        const list: Member[] = Object.entries(state).map(([id, metas]) => {
          const m = metas[metas.length - 1];
          return { id, name: m.name, color: colorFor(id), lat: m.lat, lng: m.lng, updatedAt: m.updatedAt };
        });
        setMembers(list);
      })
      .on('broadcast', { event: 'voice' }, ({ payload }) => enqueueVoice(payload as VoicePayload))
      .subscribe(async (s, err) => {
        if (disposed) return;
        if (s === 'SUBSCRIBED') {
          failures.current = 0;
          updateStatus('online');
          setLastError(null);
          await channel.track({ name: me.name, ...locRef.current, updatedAt: Date.now() });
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
  }, [channelCode, me.id, me.name, enqueueVoice, attempt]);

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

  // ---------- Lokasi saya (dibagikan lewat presence) + mode background ----------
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
        channelRef.current?.track({ name: me.name, ...loc, updatedAt: Date.now() });
      });
      if (cancelled) s();
      else stop = s;
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [me.name, channelCode]);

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
