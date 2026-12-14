export const AUTH_ENDPOINTS = {
  register: "/auth/register",
  login: "/auth/login",
  csrf: "/auth/csrf",
  logout: "/auth/logout",
  me: "/auth/me",
} as const;

export const VENDOR_ENDPOINTS = {
  profile: "/vendors/profile",
  myProfile: "/vendors/profile/me",
} as const;

export const PRODUCT_ENDPOINTS = {
  list: "/products",
  catalog: "/products/catalog",
  categories: "/products/categories",
  mine: "/products/my",
  create: "/products/",
  byId: (productId: number) => `/products/${productId}`,
  image: (productId: number) => `/products/${productId}/image`,
} as const;

export const ADMIN_ENDPOINTS = {
  vendors: "/admin/vendors",
  vendorDecision: (vendorId: number, decision: "approve" | "reject") =>
    `/admin/vendors/${vendorId}/${decision}`,
  cleanupJobs: "/products/image-cleanups",
  retryCleanupJobs: "/products/image-cleanups/retry",
  cleanupJob: (jobId: number) => `/products/image-cleanups/${jobId}`,
  requeueCleanupJob: (jobId: number) =>
    `/products/image-cleanups/${jobId}/requeue`,
} as const;

export const CART_ENDPOINTS = {
  current: "/cart/",
  items: "/cart/items",
  itemById: (itemId: number) => `/cart/items/${itemId}`,
} as const;

export const WISHLIST_ENDPOINTS = {
  lists: "/wishlists/",
  list: (wishlistId: number) => `/wishlists/${wishlistId}`,
  items: (wishlistId: number) => `/wishlists/${wishlistId}/items`,
  item: (wishlistId: number, productId: number) =>
    `/wishlists/${wishlistId}/items/${productId}`,
  moveItem: (wishlistId: number, productId: number) =>
    `/wishlists/${wishlistId}/items/${productId}/move`,
  mergeGuest: "/wishlists/merge",
} as const;

export const ORDER_ENDPOINTS = {
  create: "/orders/",
  mine: "/orders/my",
  byId: (orderId: number) => `/orders/${orderId}`,
  cancel: (orderId: number) => `/orders/${orderId}/cancel`,
  vendorMy: "/orders/vendor/my",
  adminAll: "/orders/admin/all",
  adminStatus: (orderId: number) => `/orders/admin/${orderId}/status`,
} as const;

export const PAYMENT_ENDPOINTS = {
  createOrder: (orderId: number) => `/payments/orders/${orderId}`,
  verify: "/payments/verify",
  refunds: "/payments/refunds/my",
  adminRefund: (orderId: number) => `/payments/admin/refunds/${orderId}`,
  adminRefundById: (refundId: number) => `/payments/admin/refunds/${refundId}`,
  adminRefreshRefund: (refundId: number) =>
    `/payments/admin/refunds/${refundId}/refresh`,
} as const;

export const REVIEW_ENDPOINTS = {
  product: (productId: number) => `/products/${productId}/reviews`,
  mine: (productId: number) =>
    `/reviews/my?product_id=${productId}`,
  create: "/reviews",
  byId: (reviewId: number) => `/reviews/${reviewId}`,
} as const;

export const COUPON_ENDPOINTS = {
  validate: "/coupons/validate",
  admin: "/admin/coupons",
  byId: (couponId: number) => `/admin/coupons/${couponId}`,
  active: (couponId: number) => `/admin/coupons/${couponId}/active`,
} as const;

export const RETURN_ENDPOINTS = {
  create: "/returns/",
  mine: "/returns/my",
  admin: "/returns/admin/all",
  decide: (requestId: number) => `/returns/admin/${requestId}`,
  refreshRefund: (requestId: number) =>
    `/returns/admin/${requestId}/refund/refresh`,
} as const;

export const NOTIFICATION_ENDPOINTS = {
  mine: "/notifications/my",
  markRead: (notificationId: number) =>
    `/notifications/${notificationId}/read`,
  markAllRead: "/notifications/read-all",
} as const;

export const CHAT_ENDPOINTS = {
  send: "/api/chat",
  history: (sessionId: string) =>
    `/api/chat/history/${encodeURIComponent(sessionId)}`,
} as const;
