import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { isConfigured } from './supabase';

type Props = { onJoin: (name: string, channel: string) => void };

export function JoinScreen({ onJoin }: Props) {
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('');
  const ready = name.trim().length > 0 && channel.trim().length > 0 && isConfigured;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.card}>
        <Text style={styles.logo}>📻</Text>
        <Text style={styles.title}>WalkieLoka</Text>
        <Text style={styles.subtitle}>Walkie-talkie + lokasi live untuk grup Anda</Text>

        <Text style={styles.label}>Nama Anda</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="contoh: Saddam" maxLength={24} />

        <Text style={styles.label}>Kode channel</Text>
        <TextInput
          style={styles.input}
          value={channel}
          onChangeText={(t) => setChannel(t.replace(/\s/g, ''))}
          placeholder="contoh: tim-lapangan"
          autoCapitalize="none"
          maxLength={32}
        />
        <Text style={styles.hint}>Semua orang dengan kode channel yang sama bisa saling bicara dan melihat lokasi.</Text>

        {!isConfigured && (
          <Text style={styles.error}>
            Supabase belum diatur. Isi EXPO_PUBLIC_SUPABASE_URL dan EXPO_PUBLIC_SUPABASE_ANON_KEY di file .env, lalu jalankan ulang.
          </Text>
        )}

        <Pressable
          style={[styles.button, !ready && styles.buttonDisabled]}
          disabled={!ready}
          onPress={() => onJoin(name.trim(), channel.trim())}
        >
          <Text style={styles.buttonText}>Masuk Channel</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0F172A', justifyContent: 'center', padding: 20 },
  card: { backgroundColor: '#fff', borderRadius: 20, padding: 24 },
  logo: { fontSize: 48, textAlign: 'center' },
  title: { fontSize: 28, fontWeight: '800', textAlign: 'center', color: '#0F172A' },
  subtitle: { fontSize: 14, textAlign: 'center', color: '#64748B', marginBottom: 20 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155', marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, padding: 12, fontSize: 16 },
  hint: { fontSize: 12, color: '#64748B', marginTop: 6 },
  error: { fontSize: 13, color: '#B91C1C', marginTop: 14 },
  button: { backgroundColor: '#F97316', borderRadius: 14, padding: 16, marginTop: 22, alignItems: 'center' },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
