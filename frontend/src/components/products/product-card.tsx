import Link from "next/link";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { ProductImage } from "@/components/products/product-image";
import { ProductWishlistButton } from "@/components/products/product-wishlist-button";
import { Card } from "@/components/ui/card";
import { formatProductPrice } from "@/lib/format-product-price";
import type { ProductResponse } from "@/types/product";

export function ProductCard({ product }: { product: ProductResponse }) {
  return (
    <Card className="group/card flex h-full flex-col overflow-hidden rounded-2xl transition-shadow hover:shadow-md">
      <div className="relative">
        <Link
          href={`/products/${product.id}`}
          aria-label={`View ${product.name} details`}
          className="block rounded-t-2xl focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-brand"
        >
          <ProductImage
            alt={product.name}
            imageUrl={product.image_url}
            sizes="(min-width: 1536px) 25vw, (min-width: 1280px) 30vw, (min-width: 640px) 45vw, 100vw"
            className="aspect-[4/3] w-full"
          />
        </Link>
        <div className="absolute right-2 top-2 z-10 sm:right-3 sm:top-3">
          <ProductWishlistButton
            productId={product.id}
            productName={product.name}
          />
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-brand sm:text-xs">
          {product.category}
        </p>
        <Link
          href={`/products/${product.id}`}
          className="mt-1.5 rounded-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <h3 className="line-clamp-2 text-sm font-semibold leading-5 transition-colors group-hover/card:text-brand sm:text-lg sm:leading-6">
            {product.name}
          </h3>
        </Link>
        {product.description?.trim() ? (
          <p className="mt-2 hidden line-clamp-2 text-sm leading-6 text-muted sm:block">
            {product.description}
          </p>
        ) : null}
        <div className="mt-auto pt-4">
          <p className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {formatProductPrice(product.price)}
          </p>
          <p
            className={`mt-1.5 text-xs font-medium sm:text-sm ${
              product.stock > 0 ? "text-brand" : "text-muted"
            }`}
          >
            {product.stock > 0
              ? "In stock"
              : "Out of stock"}
          </p>
        </div>
      </div>

      <div className="px-4 pb-4 sm:px-5 sm:pb-5">
        <AddToCartButton
          className="w-full px-3 text-sm"
          productId={product.id}
          productName={product.name}
          quantity={1}
          stock={product.stock}
        />
      </div>
    </Card>
  );
}
