const failedImageUrls = new Set();
const failedImageListeners = new Set();
const MAX_CACHED_FAILED_IMAGES = 256;

/**
 * @param {string | null | undefined} imageUrl
 * @returns {imageUrl is string}
 */
export function isCloudinaryImageUrl(imageUrl) {
  if (!imageUrl || imageUrl !== imageUrl.trim()) {
    return false;
  }

  try {
    const url = new URL(imageUrl);
    return (
      url.protocol === "https:" &&
      url.hostname === "res.cloudinary.com" &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.pathname.includes("/image/upload/")
    );
  } catch {
    return false;
  }
}

/**
 * @param {string | null} imageUrl
 * @returns {boolean}
 */
export function isImageUrlFailed(imageUrl) {
  return imageUrl !== null && failedImageUrls.has(imageUrl);
}

/**
 * @param {string} imageUrl
 */
export function cacheFailedImageUrl(imageUrl) {
  if (failedImageUrls.has(imageUrl)) {
    return;
  }

  if (failedImageUrls.size >= MAX_CACHED_FAILED_IMAGES) {
    const oldestImageUrl = failedImageUrls.values().next().value;
    if (oldestImageUrl !== undefined) {
      failedImageUrls.delete(oldestImageUrl);
    }
  }

  failedImageUrls.add(imageUrl);
  failedImageListeners.forEach((listener) => listener());
}

/**
 * @param {() => void} listener
 * @returns {() => void}
 */
export function subscribeToFailedImages(listener) {
  failedImageListeners.add(listener);
  return () => {
    failedImageListeners.delete(listener);
  };
}
