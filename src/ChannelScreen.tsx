import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LiveMap, type LiveMapHandle } from './LiveMap';
import {
  AudioQuality,
  createAudioPlayer,
  type AudioPlayer,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useWalkieChannel } from './useWalkieChannel';

// Rekaman kecil (mono, 16 kHz, 24 kbps) supaya pesan muat di batas pesan Supabase Realtime.
const VOICE_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 24000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.LOW,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: { mimeType: 'audio/webm', bitsPerSecond: 24000 },
};
const MAX_TALK_MS = 30_000;

type Props = { me: { id: string; name: string }; channelCode: string; onLeave: () => void };

export function ChannelScreen({ me, channelCode, onLeave }: Props) {
  const { status, members, myLocation, speaking, locationError, lastError, sendVoice, reconnectNow } = useWalkieChannel({ me, channelCode });
  const recorder = useAudioRecorder(VOICE_OPTIONS);
  const [talking, setTalking] = useState(false);
  const [sending, setSending] = useState(false);
  const startedAt = useRef(0);
  const limitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapRef = useRef<LiveMapHandle>(null);

  useEffect(() => {
    let keepAlive: AudioPlayer | null = null;
    let cancelled = false;
    (async () => {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) Alert.alert('Mikrofon', 'Izin mikrofon dibutuhkan untuk bicara.');
      // shouldPlayInBackground: suara teman tetap diputar saat layar mati / aplikasi di background.
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        shouldPlayInBackground: true,
        interruptionMode: 'mixWithOthers',
      });
      if (cancelled || Platform.OS !== 'ios') return;
      // iOS menghentikan aplikasi beberapa detik setelah layar dikunci kalau tidak ada audio yang
      // sedang diputar. Putar audio hening berulang supaya sesi audio (dan koneksi) tetap hidup
      // selama berada di channel. Android sudah dijaga oleh foreground service.
      keepAlive = createAudioPlayer(require('../assets/silence.wav'), { keepAudioSessionActive: true });
      keepAlive.loop = true;
      keepAlive.play();
    })();
    return () => {
      cancelled = true;
      keepAlive?.remove();
    };
  }, []);

  async function startTalk() {
    if (talking || sending) return;
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAt.current = Date.now();
      setTalking(true);
      limitTimer.current = setTimeout(stopTalk, MAX_TALK_MS);
    } catch (e) {
      Alert.alert('Gagal merekam', String(e));
    }
  }

  async function stopTalk() {
    if (limitTimer.current) clearTimeout(limitTimer.current);
    limitTimer.current = null;
    if (!recorder.isRecording) return;
    setTalking(false);
    const durationMs = Date.now() - startedAt.current;
    await recorder.stop();
    const uri = recorder.uri;
    if (!uri || durationMs < 400) return; // terlalu singkat, abaikan
    setSending(true);
    try {
      const ok = await sendVoice(uri, durationMs);
      if (!ok) Alert.alert('Gagal mengirim', 'Pesan suara tidak terkirim. Cek koneksi internet.');
    } finally {
      setSending(false);
    }
  }

  const others = members.filter((m) => m.id !== me.id);

  return (
    <View style={styles.root}>
      <LiveMap ref={mapRef} members={members} meId={me.id} myLocation={myLocation} />

      <SafeAreaView edges={['top']} style={styles.topBar} pointerEvents="box-none">
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.channel}>#{channelCode}</Text>
            <Pressable onPress={status === 'online' ? undefined : reconnectNow} hitSlop={8}>
              <Text style={styles.meta}>
                {status === 'online'
                  ? `🟢 Online · ${members.length} anggota`
                  : status === 'connecting'
                    ? '🟡 Menghubungkan…'
                    : '🔴 Terputus · ketuk untuk sambung ulang'}
              </Text>
              {status === 'offline' && lastError ? <Text style={styles.errorDetail}>{lastError}</Text> : null}
            </Pressable>
          </View>
          <Pressable onPress={onLeave} style={styles.leave}>
            <Text style={styles.leaveText}>Keluar</Text>
          </Pressable>
        </View>
        {others.length > 0 && (
          <View style={styles.chips}>
            {others.map((m) => (
              <Pressable
                key={m.id}
                style={[styles.chip, { borderColor: m.color }]}
                onPress={() =>
                  m.lat != null && m.lng != null && mapRef.current?.focus(m.lat, m.lng)
                }
              >
                <View style={[styles.dot, { backgroundColor: m.color }]} />
                <Text style={styles.chipText}>
                  {m.name}
                  {m.lat == null ? ' (tanpa lokasi)' : ''}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {locationError && <Text style={styles.warn}>{locationError}</Text>}
      </SafeAreaView>

      <SafeAreaView edges={['bottom']} style={styles.bottom} pointerEvents="box-none">
        <Text style={styles.speaking}>
          {speaking
            ? `🔊 ${speaking} sedang bicara…`
            : talking
              ? '🎙️ Merekam… lepas untuk kirim'
              : sending
                ? 'Mengirim…'
                : 'Tahan tombol untuk bicara'}
        </Text>
        <Pressable
          onPressIn={startTalk}
          onPressOut={stopTalk}
          disabled={status !== 'online' || sending}
          style={[styles.ptt, talking && styles.pttActive, (status !== 'online' || sending) && styles.pttDisabled]}
        >
          <Text style={styles.pttIcon}>{talking ? '🎙️' : '📻'}</Text>
          <Text style={styles.pttText}>{talking ? 'BICARA' : 'PUSH TO TALK'}</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15,23,42,0.92)',
    borderRadius: 16,
    padding: 12,
    marginTop: 8,
  },
  channel: { color: '#fff', fontSize: 18, fontWeight: '800' },
  meta: { color: '#CBD5E1', fontSize: 12, marginTop: 2 },
  errorDetail: { color: '#FCA5A5', fontSize: 10, marginTop: 2 },
  leave: { backgroundColor: '#334155', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  leaveText: { color: '#fff', fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 2,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  chipText: { fontSize: 12, fontWeight: '600', color: '#0F172A' },
  warn: { backgroundColor: '#FEF2F2', color: '#B91C1C', padding: 8, borderRadius: 8, marginTop: 8, fontSize: 12 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, alignItems: 'center', paddingBottom: 16 },
  speaking: {
    backgroundColor: 'rgba(15,23,42,0.85)',
    color: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    marginBottom: 12,
    overflow: 'hidden',
    fontWeight: '600',
  },
  ptt: {
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: '#F97316',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 6,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  pttActive: { backgroundColor: '#DC2626', transform: [{ scale: 1.08 }] },
  pttDisabled: { opacity: 0.5 },
  pttIcon: { fontSize: 40 },
  pttText: { color: '#fff', fontWeight: '800', marginTop: 4, fontSize: 13 },
});
