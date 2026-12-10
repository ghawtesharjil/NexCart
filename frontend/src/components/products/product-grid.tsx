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
      className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:gap-6 2xl:grid-cols-4"
    >
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}
