import assert from "node:assert/strict";
import test from "node:test";
import {
  cacheFailedImageUrl,
  isCloudinaryImageUrl,
  isImageUrlFailed,
  subscribeToFailedImages,
} from "../src/lib/product-image-cache.mjs";

test("accepts HTTPS Cloudinary image delivery URLs without rewriting them", () => {
  const imageUrl =
    "https://res.cloudinary.com/dhlldgsl/image/upload/v1796644710/nexcart/products/example.jpg";

  assert.equal(isCloudinaryImageUrl(imageUrl), true);
});

test("rejects malformed, insecure, and non-Cloudinary image URLs", () => {
  for (const imageUrl of [
    "not a URL",
    " https://res.cloudinary.com/demo/image/upload/sample.jpg",
    "http://res.cloudinary.com/demo/image/upload/sample.jpg",
    "https://images.example.com/demo.jpg",
    "https://res.cloudinary.com.evil.example/demo/image/upload/sample.jpg",
    "https://user:password@res.cloudinary.com/demo/image/upload/sample.jpg",
    "https://res.cloudinary.com/demo/video/upload/sample.jpg",
  ]) {
    assert.equal(isCloudinaryImageUrl(imageUrl), false, imageUrl);
  }
});

test("memoizes a failed image URL and notifies mounted images once", () => {
  const imageUrl =
    "https://res.cloudinary.com/demo/image/upload/missing-test-asset.jpg";
  let notifications = 0;
  const unsubscribe = subscribeToFailedImages(() => {
    notifications += 1;
  });

  try {
    assert.equal(isImageUrlFailed(imageUrl), false);
    cacheFailedImageUrl(imageUrl);
    assert.equal(isImageUrlFailed(imageUrl), true);
    assert.equal(notifications, 1);

    cacheFailedImageUrl(imageUrl);
    assert.equal(notifications, 1);
  } finally {
    unsubscribe();
  }
});
