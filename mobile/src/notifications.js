import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { api } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Ask permission, get the Expo push token and send it to the API so the store can
 * notify the customer about order status changes. Safe to call repeatedly; never throws.
 */
export async function registerForPush() {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('orders', {
        name: 'Order updates',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#0f9d58',
      });
    }
    if (!Device.isDevice) return null; // push tokens need a real device
    const { status: existing } = await Notifications.getPermissionsAsync();
    let status = existing;
    if (existing !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    if (!projectId) return null; // set after `eas init`
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api('/auth/me/push-token', { method: 'PUT', body: { token } });
    return token;
  } catch (e) {
    console.log('Push registration skipped:', e.message);
    return null;
  }
}
