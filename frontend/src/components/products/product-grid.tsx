import { ProductCard } from "@/components/products/product-card";
import type { ProductResponse } from "@/types/product";

export function ProductGrid({
  label,
  prioritizeFirstImage = false,
  products,
}: {
  label: string;
  prioritizeFirstImage?: boolean;
  products: ProductResponse[];
}) {
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:gap-6 2xl:grid-cols-4"
    >
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard
            imageLoading={
              prioritizeFirstImage && index === 0 ? "eager" : "lazy"
            }
            product={product}
          />
        </li>
      ))}
    </ul>
  );
}
