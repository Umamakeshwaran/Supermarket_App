export const colors = {
  primary: '#0f9d58',
  primaryDark: '#0b8048',
  primarySoft: '#e9f7ef',
  accent: '#ff7a00',
  ink: '#14212b',
  ink2: '#4a5966',
  muted: '#7b8a97',
  line: '#e6eaee',
  bg: '#f5f7f6',
  card: '#ffffff',
  red: '#dc2626',
  redSoft: '#fee2e2',
  amber: '#d97706',
  amberSoft: '#fef3c7',
  blue: '#2563eb',
  blueSoft: '#dbeafe',
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28 };

// Generous sizes so the app is comfortable for customers of all ages.
export const font = { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, xxl: 28 };

export const shadow = {
  shadowColor: '#0b2a1a',
  shadowOpacity: 0.08,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};

export const STATUS = {
  PENDING: { label: 'Pending', color: colors.amber, bg: colors.amberSoft, icon: '🕒' },
  CONFIRMED: { label: 'Confirmed', color: colors.blue, bg: colors.blueSoft, icon: '✅' },
  PREPARING: { label: 'Preparing', color: '#7c3aed', bg: '#ede9fe', icon: '🧺' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', color: '#0d9488', bg: '#ccfbf1', icon: '🛵' },
  DELIVERED: { label: 'Delivered', color: '#15803d', bg: '#dcfce7', icon: '🎉' },
  CANCELLED: { label: 'Cancelled', color: colors.red, bg: colors.redSoft, icon: '✖️' },
};
export const STATUS_FLOW = ['PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const dateLabel = (ymd) => {
  if (!ymd) return '';
  const d = new Date(`${ymd}T00:00:00+05:30`);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
};

export const dateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
