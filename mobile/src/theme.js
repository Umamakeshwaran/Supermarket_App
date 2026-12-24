// Brand palette, taken from the Mohana Mart logo: leaf green and handle orange.
// White text is readable on primary (5.1:1) but not on accent, so use onAccent there.
export const colors = {
  primary: '#2e7d32',
  primaryDark: '#1b5e20',
  primarySoft: '#e8f5e9',
  accent: '#f57c00',
  accentSoft: '#fff3e0',
  accentText: '#b45309',
  onAccent: '#1f1300',
  dark: '#17391b',
  ink: '#16241a',
  ink2: '#46564b',
  muted: '#5f6f64',
  line: '#e1e8e2',
  bg: '#f6f9f5',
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
  shadowColor: '#17391b',
  shadowOpacity: 0.08,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};

export const STATUS = {
  PENDING: { label: 'Pending', step: 'Order Placed', color: colors.amber, bg: colors.amberSoft, icon: '🕒' },
  CONFIRMED: { label: 'Confirmed', step: 'Order Confirmed', color: colors.blue, bg: colors.blueSoft, icon: '✅' },
  PREPARING: { label: 'Preparing', step: 'Preparing Order', color: '#7c3aed', bg: '#ede9fe', icon: '🧺' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', step: 'Out for Delivery', color: '#0d9488', bg: '#ccfbf1', icon: '🛵' },
  DELIVERED: { label: 'Delivered', step: 'Delivered', color: '#2e7d32', bg: '#e8f5e9', icon: '🎉' },
  CANCELLED: { label: 'Cancelled', step: 'Cancelled', color: colors.red, bg: colors.redSoft, icon: '✖️' },
};
export const STATUS_FLOW = ['PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

/** "4:35 pm" in India */
export const clock = (d) => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const dateLabel = (ymd) => {
  if (!ymd) return '';
  const d = new Date(`${ymd}T00:00:00+05:30`);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
};

export const dateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
