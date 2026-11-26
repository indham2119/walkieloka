import { useMemo, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { JoinScreen } from './src/JoinScreen';
import { ChannelScreen } from './src/ChannelScreen';
import { randomId } from './src/colors';

export default function App() {
  const myId = useMemo(() => randomId(), []);
  const [session, setSession] = useState<{ name: string; channel: string } | null>(null);

  return (
    <SafeAreaProvider>
      <StatusBar style={session ? 'dark' : 'light'} />
      {session ? (
        <ChannelScreen
          me={{ id: myId, name: session.name }}
          channelCode={session.channel}
          onLeave={() => setSession(null)}
        />
      ) : (
        <JoinScreen onJoin={(name, channel) => setSession({ name, channel })} />
      )}
    </SafeAreaProvider>
  );
}
