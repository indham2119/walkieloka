import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import * as Location from 'expo-location';
import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { supabase } from './supabase';
import { colorFor, randomId } from './colors';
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
      const player = createAudioPlayer(file.uri);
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

  // ---------- Koneksi realtime ----------
  useEffect(() => {
    const channel = supabase.channel(`walkie:${channelCode.toLowerCase()}`, {
      config: { broadcast: { self: false }, presence: { key: me.id } },
    });
    channelRef.current = channel;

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
      .subscribe(async (s) => {
        if (s === 'SUBSCRIBED') {
          setStatus('online');
          await channel.track({ name: me.name, ...locRef.current, updatedAt: Date.now() });
        } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
          setStatus('offline');
        }
      });

    return () => {
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [channelCode, me.id, me.name, enqueueVoice]);

  // ---------- Lokasi saya (dibagikan lewat presence) ----------
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setLocationError('Izin lokasi ditolak. Aktifkan di pengaturan HP.');
        return;
      }
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 5 },
        (pos) => {
          const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          locRef.current = loc;
          setMyLocation(loc);
          channelRef.current?.track({ name: me.name, ...loc, updatedAt: Date.now() });
        },
      );
      if (cancelled) sub.remove();
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [me.name]);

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

  return { status, members, myLocation, speaking, locationError, sendVoice };
}
