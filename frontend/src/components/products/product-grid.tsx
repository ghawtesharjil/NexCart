import { ProductCard } from "@/components/products/product-card";
import type { ProductResponse } from "@/types/product";

export function ProductGrid({
  label,
  products,
}: {
  label: string;
  products: ProductResponse[];
}) {
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-8 xl:grid-cols-3 2xl:grid-cols-4"
    >
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}
