export const AUTH_ENDPOINTS = {
  register: "/auth/register",
  login: "/auth/login",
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
  adminAll: "/orders/admin/all",
  adminStatus: (orderId: number) => `/orders/admin/${orderId}/status`,
} as const;

export const PAYMENT_ENDPOINTS = {
  createOrder: (orderId: number) => `/payments/orders/${orderId}`,
  verify: "/payments/verify",
} as const;
