// Delivery partner's phone: send its position to the store while a delivery is on the way.
// Android runs this as a foreground service with a visible notification, iPhone shows its location indicator, so it goes
// on with the screen locked or a map app open, using only the "while using the app" permission.
// The server decides when to stop: it answers active: 0 once nothing is out for delivery.
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { api, session } from './api';

const TASK = 'mohana-mart-delivery-location';
const EVERY_MS = 10000;
const HAS_TASKS = Platform.OS !== 'web';

let lastSent = 0;
let sending = false;
let watcher = null; // used when the background task cannot run: works while the app is open
let sentAt = null;
const listeners = new Set();
const tell = () => listeners.forEach((l) => l());

/** { sentAt }: when the store last received this phone's position. */
export const sharingState = () => ({ sentAt });
export function onSharingChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function send(coords) {
  const now = Date.now();
  if (sending || now - lastSent < EVERY_MS - 1500) return;
  sending = true;
  lastSent = now;
  try {
    if (!session.token && !(await session.load())) return await stopSharing();
    const d = await api('/admin/my-deliveries/location', {
      method: 'POST', body: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy ?? null },
    });
    if (!d.active) return await stopSharing();
    if (!d.ignored) { sentAt = now; tell(); }
  } catch (e) {
    // Signed out, or no longer a delivery partner: stop. Offline: the next position tries again.
    if (e.status === 401 || e.status === 403) await stopSharing();
  } finally {
    sending = false;
  }
}

// Must be registered when the app's code loads, also when the phone starts it in the background.
if (HAS_TASKS) {
  TaskManager.defineTask(TASK, async ({ data, error }) => {
    const last = !error && data?.locations?.[data.locations.length - 1];
    if (last) await send(last.coords);
  });
}

const isRunning = async () => !!watcher || (HAS_TASKS && (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false)));

/** 'granted', 'denied' (the phone won't ask again), 'undetermined' or 'off' (location switched off on the phone). */
export async function sharingPermission() {
  const { status, canAskAgain } = await Location.getForegroundPermissionsAsync();
  if (status !== 'granted') return canAskAgain ? 'undetermined' : 'denied';
  return (await Location.hasServicesEnabledAsync().catch(() => true)) ? 'granted' : 'off';
}

/** Start sharing if allowed (asks when ask is true). Safe to call again. Returns the same values as sharingPermission(). */
export async function startSharing({ ask = false } = {}) {
  let p = await sharingPermission();
  if (p === 'undetermined' && ask) {
    await Location.requestForegroundPermissionsAsync();
    p = await sharingPermission();
  }
  if (p !== 'granted') return p;
  if (!(await isRunning())) {
    lastSent = 0;
    try {
      if (!HAS_TASKS) throw new Error('no background tasks here');
      await Location.startLocationUpdatesAsync(TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: EVERY_MS,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        activityType: Location.ActivityType.OtherNavigation,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'Delivery on the way',
          notificationBody: 'Customers can see your location until you mark the order delivered.',
          notificationColor: '#2e7d32',
          killServiceOnDestroy: false,
        },
      });
    } catch {
      watcher = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: EVERY_MS, distanceInterval: 0 }, (l) => send(l.coords));
    }
  }
  // Don't make the customer wait for the first update.
  Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then((l) => send(l.coords)).catch(() => {});
  return 'granted';
}

export async function stopSharing() {
  watcher?.remove();
  watcher = null;
  sentAt = null;
  if (HAS_TASKS && (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false))) await Location.stopLocationUpdatesAsync(TASK).catch(() => {});
  tell();
}
