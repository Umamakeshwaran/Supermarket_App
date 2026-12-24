import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer, CommonActions, DefaultTheme, StackActions, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import * as Notifications from 'expo-notifications';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { CartProvider, useCart } from './src/context/CartContext';
import { BranchProvider } from './src/context/BranchContext';
import { StockProvider } from './src/context/StockContext';
import BranchPickerScreen from './src/screens/BranchPickerScreen';
import { AdminLoginScreen, LoginScreen, RegisterScreen } from './src/screens/AuthScreens';
import {
  AdminDashboardScreen, AdminMoreScreen, AdminOrderDetailScreen, AdminOrdersScreen, AdminPasswordScreen, AdminStockScreen,
} from './src/screens/AdminScreens';
import { PartnerDeliveryScreen, PartnerHomeScreen } from './src/screens/PartnerScreens';
import { PinPickerScreen, TrackDeliveryScreen } from './src/screens/TrackingScreens';
import HomeScreen from './src/screens/HomeScreen';
import ProductListScreen from './src/screens/ProductListScreen';
import ProductDetailScreen from './src/screens/ProductDetailScreen';
import CartScreen from './src/screens/CartScreen';
import { InvoiceScreen, OrderDetailScreen, OrdersScreen, OrderSuccessScreen } from './src/screens/OrderScreens';
import { AccountScreen, ChangePasswordScreen, DeleteAccountScreen, EditProfileScreen } from './src/screens/AccountScreens';
import OfferPopup, { markOfferSeen, offerParams } from './src/components/OfferPopup';
import StockNotice from './src/components/StockNotice';
import useReturnHome from './src/useReturnHome';
import { colors } from './src/theme';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navigationRef = createNavigationContainerRef();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.bg } };

function TabIcon({ emoji, focused }) {
  return <Text style={{ fontSize: focused ? 26 : 22, opacity: focused ? 1 : 0.6 }}>{emoji}</Text>;
}

function Tabs() {
  const insets = useSafeAreaInsets();
  const cart = useCart();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        tabBarStyle: { height: 64 + insets.bottom, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 8) },
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarIcon: (p) => <TabIcon emoji="🏠" {...p} /> }} />
      <Tab.Screen name="Browse" component={ProductListScreen} options={{ tabBarIcon: (p) => <TabIcon emoji="🔍" {...p} /> }} />
      <Tab.Screen
        name="Cart"
        component={CartScreen}
        options={{
          tabBarIcon: (p) => <TabIcon emoji="🛒" {...p} />,
          tabBarBadge: cart.count ? cart.count : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.accent, color: colors.onAccent, fontWeight: '800' },
        }}
      />
      <Tab.Screen name="Orders" component={OrdersScreen} options={{ tabBarIcon: (p) => <TabIcon emoji="🧾" {...p} /> }} />
      <Tab.Screen name="Account" component={AccountScreen} options={{ tabBarIcon: (p) => <TabIcon emoji="👤" {...p} /> }} />
    </Tab.Navigator>
  );
}

const ADMIN_DARK = colors.dark;

function AdminTabs() {
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: ADMIN_DARK,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        tabBarStyle: { height: 64 + insets.bottom, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 8) },
      }}
    >
      <Tab.Screen name="AdminHome" component={AdminDashboardScreen} options={{ title: 'Dashboard', tabBarIcon: (p) => <TabIcon emoji="📊" {...p} /> }} />
      <Tab.Screen name="AdminOrders" component={AdminOrdersScreen} options={{ title: 'Orders', tabBarIcon: (p) => <TabIcon emoji="🧾" {...p} /> }} />
      <Tab.Screen name="AdminStock" component={AdminStockScreen} options={{ title: 'Stock', tabBarIcon: (p) => <TabIcon emoji="📦" {...p} /> }} />
      <Tab.Screen name="AdminMore" component={AdminMoreScreen} options={{ title: 'More', tabBarIcon: (p) => <TabIcon emoji="⚙️" {...p} /> }} />
    </Tab.Navigator>
  );
}

const openOffer = (o) => navigationRef.dispatch(StackActions.push('ProductList', offerParams(o)));
// Don't cover the cart, the order confirmation or the branch picker with an offer.
const offerBusy = () => !navigationRef.isReady() || ['Cart', 'OrderSuccess', 'BranchPicker', 'DeleteAccount', 'TrackDelivery', 'PinPicker'].includes(navigationRef.getCurrentRoute()?.name);

function Root() {
  const { user, admin, ready } = useAuth();
  const [navReady, setNavReady] = useState(false);
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef(null);
  const openedFromAlert = useRef(0);

  // Customers who were away longer than the store's limit start again on Home, unless they came back
  // by tapping a notification: that opens what it is about.
  useReturnHome(!!user && !admin, () => {
    if (!navigationRef.isReady() || Date.now() - openedFromAlert.current < 3000) return;
    navigationRef.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'Tabs' }] }));
  });

  // Tapping a notification opens what it is about, also when the app was closed: customers get the offer's
  // products or their order, admins get the order or the stock list.
  useEffect(() => {
    if (!response || !navReady || !(user || admin)) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const { identifier, content } = response.notification.request;
    if (handled.current === identifier) return;
    handled.current = identifier;
    openedFromAlert.current = Date.now();
    const data = content.data || {};
    if (admin?.role === 'DELIVERY_PARTNER') {
      if (data.orderId) navigationRef.navigate('PartnerDelivery', { id: Number(data.orderId) });
    } else if (admin) {
      if (data.orderId) navigationRef.navigate('AdminOrderDetail', { id: Number(data.orderId) });
      else if (data.productId) navigationRef.navigate('AdminTabs', { screen: 'AdminStock', params: { filter: data.type === 'OUT_OF_STOCK' ? 'out' : 'low', at: Date.now() } });
    } else if (data.type === 'OFFER') {
      if (data.notifiedAt) markOfferSeen(data.notifiedAt);
      openOffer(data);
    } else if (data.type === 'TRACK' && data.orderId) {
      navigationRef.navigate('TrackDelivery', { id: Number(data.orderId) });
    } else if (data.orderId) {
      navigationRef.navigate('OrderDetail', { id: Number(data.orderId) });
    }
    Notifications.clearLastNotificationResponse();
  }, [response, navReady, user, admin]);

  if (!ready) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
        <Image source={require('./assets/logo.png')} style={{ width: 220, height: 196 }} resizeMode="contain" accessibilityLabel="Mohana Mart" />
        <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }} />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} theme={theme} onReady={() => setNavReady(true)}>
      <Stack.Navigator
        screenOptions={{
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: '800' },
          headerShadowVisible: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        {admin?.role === 'DELIVERY_PARTNER' ? (
          <>
            <Stack.Screen name="PartnerHome" component={PartnerHomeScreen} options={{ headerShown: false }} />
            <Stack.Screen name="PartnerDelivery" component={PartnerDeliveryScreen} options={{ title: 'Delivery' }} />
            <Stack.Screen name="AdminPassword" component={AdminPasswordScreen} options={{ title: 'Change password' }} />
          </>
        ) : admin ? (
          <>
            <Stack.Screen name="AdminTabs" component={AdminTabs} options={{ headerShown: false }} />
            <Stack.Screen name="AdminOrderDetail" component={AdminOrderDetailScreen} options={{ title: 'Order' }} />
            <Stack.Screen name="AdminPassword" component={AdminPasswordScreen} options={{ title: 'Change password' }} />
          </>
        ) : !user ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Register" component={RegisterScreen} options={{ headerShown: false }} />
            <Stack.Screen name="AdminLogin" component={AdminLoginScreen} options={{ headerShown: false }} />
          </>
        ) : (
          <>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="ProductList" component={ProductListScreen} options={{ title: 'Products' }} />
            <Stack.Screen name="ProductDetail" component={ProductDetailScreen} options={{ title: '' }} />
            <Stack.Screen name="OrderDetail" component={OrderDetailScreen} options={{ title: 'Order details' }} />
            <Stack.Screen name="TrackDelivery" component={TrackDeliveryScreen} options={{ title: 'Track delivery' }} />
            <Stack.Screen name="PinPicker" component={PinPickerScreen} options={{ title: 'Your door on the map' }} />
            <Stack.Screen name="Invoice" component={InvoiceScreen} options={{ title: 'Invoice' }} />
            <Stack.Screen name="OrderSuccess" component={OrderSuccessScreen} options={{ headerShown: false, gestureEnabled: false, animation: 'fade' }} />
            <Stack.Screen name="EditProfile" component={EditProfileScreen} options={{ title: 'Edit profile' }} />
            <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} options={{ title: 'Change password' }} />
            <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} options={{ title: 'Delete account' }} />
            <Stack.Screen name="BranchPicker" component={BranchPickerScreen} options={{ title: 'Choose your branch', presentation: 'modal' }} />
          </>
        )}
      </Stack.Navigator>
      {user && !admin ? <StockNotice onViewCart={() => navigationRef.navigate('Tabs', { screen: 'Cart' })} /> : null}
      {user && !admin && user.offerAlerts !== false ? <OfferPopup onOpen={openOffer} busy={offerBusy} /> : null}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <CartProvider>
          <BranchProvider>
            <StockProvider>
              <StatusBar style="dark" />
              <Root />
            </StockProvider>
          </BranchProvider>
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
