import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

/**
 * Mode background:
 * Update lokasi lewat task background membuat aplikasi tetap hidup saat layar mati
 * atau saat membuka aplikasi lain (Android: foreground service + notifikasi tetap,
 * iOS: mode background "location"). Selama aplikasi hidup, koneksi realtime tetap
 * tersambung sehingga suara dari teman tetap diputar (mode background "audio").
 */
export const LOCATION_TASK = 'walkieloka-location';

type Listener = (loc: { lat: number; lng: number }) => void;
let listener: Listener | null = null;

// Harus didefinisikan di level atas modul (diimpor dari index.ts) agar terdaftar saat start.
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const last = data.locations[data.locations.length - 1];
  listener?.({ lat: last.coords.latitude, lng: last.coords.longitude });
});

/** Mulai berbagi lokasi + jaga aplikasi tetap aktif di background. Mengembalikan fungsi untuk berhenti. */
export async function startBackgroundMode(channelCode: string, onLocation: Listener): Promise<() => void> {
  listener = onLocation;

  try {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 5000,
      distanceInterval: 5,
      deferredUpdatesInterval: 0,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.Other,
      foregroundService: {
        notificationTitle: 'WalkieLoka aktif',
        notificationBody: `Channel #${channelCode}: suara & lokasi tetap berjalan`,
        notificationColor: '#F97316',
        killServiceOnDestroy: true,
      },
    });
    // Kirim posisi awal segera, tanpa menunggu update pertama.
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      .then((p) => listener?.({ lat: p.coords.latitude, lng: p.coords.longitude }))
      .catch(() => {});
    return () => {
      listener = null;
      Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => {});
    };
  } catch (e) {
    // Contoh: di Expo Go mode background tidak tersedia. Pakai mode biasa (hanya saat aplikasi terbuka).
    console.warn('Mode background tidak tersedia, pakai mode biasa', e);
    const sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 5 },
      (pos) => listener?.({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
    );
    return () => {
      listener = null;
      sub.remove();
    };
  }
}
