const priceFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatProductPrice(price: number | string): string {
  const parsedPrice =
    typeof price === "number"
      ? price
      : /^\d+(?:\.\d+)?$/.test(price.trim())
        ? Number(price)
        : NaN;

  if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
    throw new TypeError("The product service returned an invalid price.");
  }

  return priceFormatter.format(parsedPrice);
}
