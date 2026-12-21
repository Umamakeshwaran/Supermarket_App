import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, Pressable } from 'react-native';
import { getLocation, findBranches } from '../context/BranchContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../context/AuthContext';
import { Button, Input, FadeIn } from '../components/ui';
import { colors, font, radius } from '../theme';

export function AddressFields({ value, onChange, errors = {} }) {
  const set = (k) => (t) => onChange({ ...value, [k]: t });
  return (
    <>
      <Input label="House / Flat no., Street *" value={value.line1} onChangeText={set('line1')} error={errors.line1} placeholder="No. 12, 3rd Cross Street" />
      <Input label="Area / Locality" value={value.line2} onChangeText={set('line2')} placeholder="Anna Nagar" />
      <Input label="Landmark" value={value.landmark} onChangeText={set('landmark')} placeholder="Tower Park" />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Input style={{ flex: 1 }} label="City *" value={value.city} onChangeText={set('city')} error={errors.city} />
        <Input style={{ flex: 1 }} label="PIN code *" value={value.pincode} onChangeText={set('pincode')} keyboardType="number-pad" maxLength={6} error={errors.pincode} />
      </View>
      <Input label="State *" value={value.state} onChangeText={set('state')} error={errors.state} placeholder="Tamil Nadu" />
    </>
  );
}

export function validateAddress(a) {
  const e = {};
  if (!a.line1 || a.line1.trim().length < 3) e.line1 = 'Enter your house / street';
  if (!a.city || a.city.trim().length < 2) e.city = 'Enter city';
  if (!a.state || a.state.trim().length < 2) e.state = 'Enter state';
  if (!/^\d{6}$/.test(a.pincode || '')) e.pincode = '6-digit PIN';
  return e;
}

function Hero({ title, subtitle }) {
  return (
    <LinearGradient colors={['#388e3c', '#2e7d32', '#1b5e20']} style={s.hero}>
      <SafeAreaView edges={['top']}>
        <FadeIn>
          {title ? (
            <>
              <View style={s.markTile}><Image source={require('../../assets/logo-mark.png')} style={s.mark} resizeMode="contain" /></View>
              <Text style={s.heroTitle}>{title}</Text>
            </>
          ) : (
            <View style={s.logoTile}><Image source={require('../../assets/logo.png')} style={s.logo} resizeMode="contain" accessibilityLabel="Mohana Mart" /></View>
          )}
          <Text style={[s.heroSub, !title && { textAlign: 'center' }]}>{subtitle}</Text>
        </FadeIn>
      </SafeAreaView>
    </LinearGradient>
  );
}

export function LoginScreen({ navigation }) {
  const { login } = useAuth();
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    if (!/^[6-9]\d{9}$/.test(mobile)) return setError('Enter your 10-digit mobile number');
    if (!password) return setError('Enter your password');
    setBusy(true);
    try {
      await login(mobile, password);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <Hero subtitle="Fresh groceries delivered to your door" />
        <FadeIn delay={100} style={s.card}>
          <Text style={s.cardTitle}>Welcome back 👋</Text>
          <Input label="Mobile number" value={mobile} onChangeText={setMobile} keyboardType="phone-pad" maxLength={10} placeholder="98765 43210"
            right={<Text style={s.prefix}>+91</Text>} />
          <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry={!show} placeholder="Your password"
            right={<Text onPress={() => setShow(!show)} style={s.show}>{show ? 'Hide' : 'Show'}</Text>} />
          {error ? <Text style={s.err}>{error}</Text> : null}
          <Button title="Log in" onPress={submit} loading={busy} />
          <Pressable onPress={() => navigation.navigate('Register')} style={{ marginTop: 18 }}>
            <Text style={s.switch}>New here? <Text style={{ color: colors.primary, fontWeight: '800' }}>Create an account</Text></Text>
          </Pressable>
        </FadeIn>
        <Pressable onPress={() => navigation.navigate('AdminLogin')} style={s.adminLink} accessibilityRole="button">
          <Text style={s.adminLinkText}>🔐 Store admin? <Text style={{ fontWeight: '800' }}>Log in here</Text></Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function AdminLoginScreen({ navigation }) {
  const { adminLogin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter your admin email');
    if (!password) return setError('Enter your password');
    setBusy(true);
    try {
      await adminLogin(email.trim().toLowerCase(), password);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <LinearGradient colors={['#2b5a30', colors.dark, '#0e2411']} style={s.hero}>
          <SafeAreaView edges={['top']}>
            <FadeIn>
              <View style={s.markTile}><Image source={require('../../assets/logo-mark.png')} style={s.mark} resizeMode="contain" /></View>
              <Text style={s.heroTitle}>Store admin</Text>
              <Text style={[s.heroSub, { color: '#cbd5e1' }]}>Manage orders, deliveries and stock</Text>
            </FadeIn>
          </SafeAreaView>
        </LinearGradient>
        <FadeIn delay={100} style={s.card}>
          <Text style={s.cardTitle}>Admin log in</Text>
          <Input label="Admin email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false}
            autoComplete="email" placeholder="admin@mpmart.in" />
          <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry={!show} placeholder="Admin password"
            right={<Text onPress={() => setShow(!show)} style={s.show}>{show ? 'Hide' : 'Show'}</Text>} />
          {error ? <Text style={s.err}>{error}</Text> : null}
          <Button title="Log in as admin" onPress={submit} loading={busy} />
          <Pressable onPress={() => navigation.goBack()} style={{ marginTop: 18 }}>
            <Text style={s.switch}>Shopping instead? <Text style={{ color: colors.primary, fontWeight: '800' }}>Customer log in</Text></Text>
          </Pressable>
        </FadeIn>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function RegisterScreen({ navigation }) {
  const { register } = useAuth();
  const [f, setF] = useState({ name: '', mobile: '', password: '', confirm: '', dob: '' });
  const [address, setAddress] = useState({ line1: '', line2: '', landmark: '', city: '', state: '', pincode: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (t) => setF({ ...f, [k]: t });
  // Branch: suggested from the phone's location (asked once) or the PIN code; the customer can pick another.
  const [coords, setCoords] = useState(null);
  const [located, setLocated] = useState(false);
  const [branches, setBranches] = useState(null);
  const [branchId, setBranchId] = useState(null);
  const [picked, setPicked] = useState(false);
  useEffect(() => {
    getLocation({ ask: true }).then((c) => { setCoords(c); setLocated(true); });
  }, []);
  const pin = /^\d{6}$/.test(address.pincode) ? address.pincode : null;
  useEffect(() => {
    if (!located) return;
    findBranches({ coords, pincode: pin })
      .then((r) => {
        setBranches(r);
        if (!picked) setBranchId(r.recommendedId);
      })
      .catch(() => {});
  }, [located, coords, pin]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    const e = validateAddress(address);
    if (f.name.trim().length < 2) e.name = 'Enter your full name';
    if (!/^[6-9]\d{9}$/.test(f.mobile)) e.mobile = 'Enter a valid 10-digit mobile number';
    if (f.password.length < 6) e.password = 'At least 6 characters';
    if (f.confirm !== f.password) e.confirm = 'Passwords do not match';
    if (f.dob && !/^\d{4}-\d{2}-\d{2}$/.test(f.dob)) e.dob = 'Use YYYY-MM-DD, e.g. 1990-05-21';
    setErrors(e);
    setError('');
    if (Object.keys(e).length) return setError('Please fix the highlighted fields');
    setBusy(true);
    try {
      await register({ name: f.name.trim(), mobile: f.mobile, password: f.password, dob: f.dob || null, address, branchId, lat: coords?.lat ?? null, lng: coords?.lng ?? null });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
        <Hero title="Create account" subtitle="It takes less than a minute" />
        <View style={s.card}>
          <Text style={s.group}>Your details</Text>
          <Input label="Full name *" value={f.name} onChangeText={set('name')} error={errors.name} autoCapitalize="words" />
          <Input label="Mobile number *" value={f.mobile} onChangeText={set('mobile')} keyboardType="phone-pad" maxLength={10} error={errors.mobile}
            right={<Text style={s.prefix}>+91</Text>} />
          <Input label="Password *" value={f.password} onChangeText={set('password')} secureTextEntry error={errors.password} />
          <Input label="Confirm password *" value={f.confirm} onChangeText={set('confirm')} secureTextEntry error={errors.confirm} />
          <Input label="Date of birth (optional)" value={f.dob} onChangeText={set('dob')} placeholder="YYYY-MM-DD" maxLength={10} error={errors.dob} />
          <Text style={[s.group, { marginTop: 8 }]}>Delivery address</Text>
          <AddressFields value={address} onChange={setAddress} errors={errors} />
          <Text style={[s.group, { marginTop: 8 }]}>Your branch</Text>
          {!branches ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <ActivityIndicator color={colors.primary} />
              <Text style={s.hint}>Finding the nearest branch…</Text>
            </View>
          ) : (
            <View style={{ gap: 8, marginBottom: 14 }}>
              <Text style={s.hint}>
                {coords ? 'Sorted by distance from where you are now.' : pin ? 'Suggested from your PIN code.' : 'Enter your PIN code, or allow location, to find the nearest branch.'}
              </Text>
              {branches.branches.map((b) => {
                const on = b.id === branchId;
                const blocked = b.servesPincode === false;
                return (
                  <Pressable key={b.id} disabled={blocked} onPress={() => { setBranchId(b.id); setPicked(true); }}
                    style={[s.branch, on && s.branchOn, blocked && { opacity: 0.45 }]} accessibilityLabel={`Shop from ${b.name}`}>
                    <Text style={[s.branchName, on && { color: colors.primaryDark }]}>{on ? '● ' : '○ '}{b.name}{b.id === branches.recommendedId ? '  · suggested' : ''}</Text>
                    <Text style={s.hint}>{b.area || b.city}{b.distanceKm !== null ? ` · ${b.distanceKm} km` : ''}{blocked ? ` · does not deliver to ${pin}` : ''}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          {error ? <Text style={s.err}>{error}</Text> : null}
          <Button title="Create account" onPress={submit} loading={busy} />
          <Pressable onPress={() => navigation.goBack()} style={{ marginTop: 18 }}>
            <Text style={s.switch}>Already registered? <Text style={{ color: colors.primary, fontWeight: '800' }}>Log in</Text></Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  hint: { fontSize: font.sm, color: colors.ink2 },
  branch: { borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.md, padding: 12, backgroundColor: '#fff' },
  branchOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  branchName: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  hero: { paddingHorizontal: 24, paddingBottom: 60, paddingTop: 20 },
  logoTile: { alignSelf: 'center', backgroundColor: '#fff', borderRadius: radius.xl, paddingHorizontal: 22, paddingVertical: 16, marginTop: 10, marginBottom: 10 },
  logo: { width: 190, height: 169 },
  markTile: { alignSelf: 'flex-start', backgroundColor: '#fff', borderRadius: radius.lg, padding: 8, marginTop: 10 },
  mark: { width: 48, height: 58 },
  heroTitle: { color: '#fff', fontSize: 34, fontWeight: '900', marginTop: 8, letterSpacing: -0.5 },
  heroSub: { color: '#e8f5e9', fontSize: font.lg, marginTop: 4 },
  card: { backgroundColor: '#fff', marginHorizontal: 16, marginTop: -36, borderRadius: radius.xl, padding: 22, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 20, elevation: 4 },
  cardTitle: { fontSize: font.xl, fontWeight: '800', color: colors.ink, marginBottom: 18 },
  group: { fontSize: font.sm, fontWeight: '800', color: colors.primaryDark, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 12 },
  prefix: { color: colors.muted, fontWeight: '700', fontSize: font.md },
  show: { color: colors.primary, fontWeight: '700', padding: 4 },
  err: { color: colors.red, marginBottom: 12, fontSize: font.sm },
  switch: { textAlign: 'center', fontSize: font.md, color: colors.ink2 },
  adminLink: { alignSelf: 'center', marginTop: 22, marginBottom: 30, paddingVertical: 10, paddingHorizontal: 16 },
  adminLinkText: { color: colors.muted, fontSize: font.sm },
});
