import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, BASE_URL } from '../api';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';
import { Button, Input, Tap } from '../components/ui';
import { AddressFields, validateAddress } from './AuthScreens';
import { colors, font, radius, shadow } from '../theme';

function Row({ icon, label, onPress, danger }) {
  return (
    <Tap onPress={onPress} style={s.row} accessibilityLabel={label}>
      <Text style={{ fontSize: 22 }}>{icon}</Text>
      <Text style={[s.rowLabel, danger && { color: colors.red }]}>{label}</Text>
      <Text style={s.chev}>›</Text>
    </Tap>
  );
}

export function AccountScreen({ navigation }) {
  const { branch } = useBranch();
  const { user, setUser, logout } = useAuth();
  const setAlerts = async (enabled) => {
    setUser({ ...user, offerAlerts: enabled }); // switch at once, undo if the server refuses
    try {
      setUser((await api('/auth/me/offer-alerts', { method: 'PUT', body: { enabled } })).user);
    } catch (e) {
      setUser({ ...user });
      Alert.alert('Could not change this', e.message);
    }
  };
  const a = user.address;
  const confirmLogout = () => Alert.alert('Log out?', '', [{ text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive', onPress: logout }]);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={s.title}>Account</Text>
          <Tap onPress={confirmLogout} style={s.logoutTop} accessibilityLabel="Log out">
            <Text style={s.logoutTopText}>🚪 Log out</Text>
          </Tap>
        </View>
        <View style={s.profile}>
          <View style={s.avatar}><Text style={s.avatarText}>{user.name[0]?.toUpperCase()}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.name}>{user.name}</Text>
            <Text style={s.muted}>+91 {user.mobile}</Text>
            {user.dob ? <Text style={s.muted}>🎂 {user.dob}</Text> : null}
          </View>
        </View>
        <View style={s.card}>
          <Text style={s.cardTitle}>📍 Delivery address</Text>
          <Text style={s.body}>{[a.line1, a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(', ')}</Text>
          <Text style={s.body}>{a.city}, {a.state} – {a.pincode}</Text>
        </View>
        <View style={s.card}>
          <Row icon="✏️" label="Edit profile & address" onPress={() => navigation.navigate('EditProfile')} />
          <Row icon="📍" label={user.pin ? 'Your door on the map' : 'Mark your door on the map'} onPress={() => navigation.navigate('PinPicker')} />
          <Row icon="🏬" label={`Your branch: ${branch?.name || 'choose one'}`} onPress={() => navigation.navigate('BranchPicker')} />
          <Row icon="🧾" label="My orders" onPress={() => navigation.navigate('Orders')} />
          <View style={s.row}>
            <Text style={{ fontSize: 22 }}>🔔</Text>
            <Text style={s.rowLabel}>Offer notifications</Text>
            <Switch value={user.offerAlerts !== false} onValueChange={setAlerts} trackColor={{ true: colors.primary }} thumbColor="#fff" accessibilityLabel="Offer notifications" />
          </View>
          <Row icon="🔒" label="Change password" onPress={() => navigation.navigate('ChangePassword')} />
          <Row icon="📄" label="Privacy policy" onPress={() => Linking.openURL(`${BASE_URL}/privacy`)} />
          <Row icon="🚪" label="Log out" danger onPress={confirmLogout} />
        </View>
        <View style={s.card}>
          <Row icon="🗑️" label="Delete account" danger onPress={() => navigation.navigate('DeleteAccount')} />
        </View>
        <Text style={[s.muted, { textAlign: 'center', fontSize: 11 }]}>Mohana Mart v1.0.0 · {BASE_URL}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

export function EditProfileScreen({ navigation }) {
  const { user, updateProfile } = useAuth();
  const [name, setName] = useState(user.name);
  const [dob, setDob] = useState(user.dob || '');
  const [address, setAddress] = useState({
    line1: user.address.line1 || '', line2: user.address.line2 || '', landmark: user.address.landmark || '',
    city: user.address.city || '', state: user.address.state || '', pincode: user.address.pincode || '',
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const e = validateAddress(address);
    if (name.trim().length < 2) e.name = 'Enter your name';
    if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) e.dob = 'Use YYYY-MM-DD';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await updateProfile({ name: name.trim(), dob: dob || null, address });
      Alert.alert('Saved', 'Your profile has been updated.');
      navigation.goBack();
    } catch (err) {
      Alert.alert('Could not save', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Input label="Full name" value={name} onChangeText={setName} error={errors.name} />
        <Input label="Mobile number" value={user.mobile} editable={false} style={{ opacity: 0.6 }} />
        <Input label="Date of birth (optional)" value={dob} onChangeText={setDob} placeholder="YYYY-MM-DD" maxLength={10} error={errors.dob} />
        <Text style={s.group}>Delivery address</Text>
        <AddressFields value={address} onChange={setAddress} errors={errors} />
        <Button title="Save changes" onPress={save} loading={busy} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function ChangePasswordScreen({ navigation }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError('');
    if (next.length < 6) return setError('New password must be at least 6 characters');
    if (next !== confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api('/auth/me/password', { method: 'PUT', body: { currentPassword: cur, newPassword: next } });
      Alert.alert('Done', 'Password changed');
      navigation.goBack();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 18 }} keyboardShouldPersistTaps="handled">
      <Input label="Current password" value={cur} onChangeText={setCur} secureTextEntry />
      <Input label="New password" value={next} onChangeText={setNext} secureTextEntry />
      <Input label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry />
      {error ? <Text style={{ color: colors.red, marginBottom: 12 }}>{error}</Text> : null}
      <Button title="Change password" onPress={save} loading={busy} />
    </ScrollView>
  );
}

export function DeleteAccountScreen() {
  const { logout } = useAuth();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const doDelete = () =>
    Alert.alert('Delete account permanently?', 'Your profile, address and login will be erased. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          setError('');
          try {
            await api('/auth/me', { method: 'DELETE', body: { password } });
            Alert.alert('Account deleted', 'Your account has been deleted.');
            await logout();
          } catch (e) {
            setError(e.message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 18, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Text style={s.body}>Deleting your account erases your name, mobile number, password, date of birth and saved address.</Text>
      <Text style={s.body}>Past order records are kept without your personal details, for the store's accounting. Orders in progress must be delivered or cancelled first.</Text>
      <Input label="Enter your password to confirm" value={password} onChangeText={setPassword} secureTextEntry />
      {error ? <Text style={{ color: colors.red }}>{error}</Text> : null}
      <Button title="Delete my account" variant="danger" onPress={doDelete} loading={busy} disabled={!password} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  logoutTop: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: '#fee2e2' },
  logoutTopText: { color: colors.red, fontWeight: '800', fontSize: font.sm },
  title: { fontSize: font.xxl, fontWeight: '900', color: colors.ink },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.primary, borderRadius: radius.lg, padding: 18 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 26, fontWeight: '900', color: colors.primary },
  name: { fontSize: font.xl, fontWeight: '900', color: '#fff' },
  muted: { color: colors.muted, fontSize: font.sm },
  card: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, gap: 4, ...shadow, shadowOpacity: 0.04 },
  cardTitle: { fontSize: font.md, fontWeight: '800', color: colors.ink, marginBottom: 4 },
  body: { fontSize: font.md, color: colors.ink2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  rowLabel: { flex: 1, fontSize: font.md, fontWeight: '600', color: colors.ink },
  chev: { fontSize: 24, color: colors.muted },
  group: { fontSize: font.sm, fontWeight: '800', color: colors.primaryDark, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12, marginTop: 6 },
});
