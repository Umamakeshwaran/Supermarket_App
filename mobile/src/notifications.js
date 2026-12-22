import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { api } from './api';

Notifications.setNotificationHandler({
  handleNotification: async (n) => ({
    // With the app open, a new offer shows as the in-app pop-up instead of a banner.
    shouldShowBanner: n.request.content.data?.type !== 'OFFER',
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Ask permission, get the Expo push token and send it to the API: customers get order status
 * updates, admins get new-order and stock alerts. Safe to call repeatedly; never throws.
 */
export async function registerForPush(path = '/auth/me/push-token') {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('orders', {
        name: 'Orders and alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2e7d32',
      });
      await Notifications.setNotificationChannelAsync('offers', {
        name: 'Offers',
        importance: Notifications.AndroidImportance.HIGH,
        lightColor: '#f57c00',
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
    await api(path, { method: 'PUT', body: { token } });
    return token;
  } catch (e) {
    console.log('Push registration skipped:', e.message);
    return null;
  }
}
