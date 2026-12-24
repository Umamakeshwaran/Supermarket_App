// Convert DB rows (snake_case, 0/1 flags) into API objects (camelCase, booleans).

function stockStatus(p) {
  if (p.stock <= 0) return 'OUT_OF_STOCK';
  if (p.stock <= p.low_stock_threshold) return 'LOW_STOCK';
  return 'IN_STOCK';
}

function product(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    categoryId: p.category_id,
    categoryName: p.category_name,
    price: p.price,
    mrp: p.mrp,
    discountPercent: p.mrp && p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0,
    unit: p.unit,
    barcode: p.barcode, // selected by admin queries only; left out of customer responses
    stock: p.stock,
    lowStockThreshold: p.low_stock_threshold,
    maxPerOrder: p.max_per_order,
    stockStatus: stockStatus(p),
    imageUrl: p.image_url,
    emoji: p.emoji,
    isFeatured: !!p.is_featured,
    isActive: !!p.is_active,
    // Branch figures: price, MRP, stock and low-stock level above are the branch's own when branch_id is set.
    branchId: p.branch_id ?? null,
    isAvailable: p.is_available === undefined ? undefined : !!p.is_available,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

function category(c) {
  return {
    id: c.id,
    name: c.name,
    emoji: c.emoji,
    color: c.color,
    imageUrl: c.image_url,
    sortOrder: c.sort_order,
    isActive: !!c.is_active,
    productCount: c.product_count,
  };
}

function user(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    mobile: u.mobile,
    address: {
      line1: u.address_line1,
      line2: u.address_line2,
      landmark: u.landmark,
      city: u.city,
      state: u.state,
      pincode: u.pincode,
    },
    dob: u.dob,
    branchId: u.branch_id ?? null,
    branchName: u.branch_name ?? undefined,
    offerAlerts: u.offer_alerts === undefined ? undefined : !!u.offer_alerts,
    location: u.lat !== null && u.lat !== undefined ? { lat: u.lat, lng: u.lng } : null,
    pin: u.pin_lat !== null && u.pin_lat !== undefined ? { lat: u.pin_lat, lng: u.pin_lng } : null,
    isActive: u.is_active === undefined ? true : !!u.is_active,
    createdAt: u.created_at,
    orderCount: u.order_count,
    totalSpent: u.total_spent,
    lastOrderAt: u.last_order_at,
  };
}

function order(o, items, history) {
  if (!o) return null;
  return {
    id: o.id,
    orderNo: o.order_no,
    userId: o.user_id,
    branchId: o.branch_id ?? null,
    branchName: o.branch_name ?? null,
    status: o.status,
    deliveryType: o.delivery_type,
    deliveryDate: o.delivery_date,
    slotId: o.slot_id,
    slotLabel: o.slot_label,
    etaMinutes: o.eta_minutes,
    address: JSON.parse(o.address_json),
    contactName: o.contact_name,
    contactMobile: o.contact_mobile,
    itemCount: o.item_count,
    subtotal: o.subtotal,
    savings: o.savings,
    deliveryCharge: o.delivery_charge,
    total: o.total,
    paymentPreference: o.payment_preference,
    paymentStatus: o.payment_status,
    paymentMethod: o.payment_method,
    paymentReference: o.payment_reference,
    paidAt: o.paid_at,
    partnerId: o.partner_id ?? null,
    partnerName: o.partner_name ?? null,
    pin: o.dest_lat !== null && o.dest_lat !== undefined ? { lat: o.dest_lat, lng: o.dest_lng } : null,
    notes: o.notes,
    cancelReason: o.cancel_reason,
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    items: items
      ? items.map((i) => ({
          id: i.id,
          productId: i.product_id,
          name: i.name,
          unit: i.unit,
          imageUrl: i.image_url,
          emoji: i.emoji,
          price: i.price,
          mrp: i.mrp,
          quantity: i.quantity,
          lineTotal: i.line_total,
        }))
      : undefined,
    history: history
      ? history.map((h) => ({ status: h.status, note: h.note, actor: h.actor, at: h.created_at }))
      : undefined,
  };
}

function addressText(a) {
  return [a.line1, a.line2, a.landmark && `Near ${a.landmark}`, a.city, `${a.state} - ${a.pincode}`]
    .filter(Boolean)
    .join(', ');
}

module.exports = { product, category, user, order, stockStatus, addressText };
