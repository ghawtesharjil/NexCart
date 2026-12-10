import Link from "next/link";
import { ProductGrid } from "@/components/products/product-grid";
import type { ProductResponse } from "@/types/product";

export function ProductSection({
  actionHref = "/products",
  actionLabel = "View all products",
  description,
  id,
  products,
  title,
}: {
  actionHref?: string;
  actionLabel?: string;
  description: string;
  id?: string;
  products: ProductResponse[];
  title: string;
}) {
  if (products.length === 0) {
    return null;
  }

  return (
    <section className="py-12 sm:py-16" id={id}>
      <div className="mb-6 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            className="font-editorial text-3xl font-normal tracking-[-0.02em] text-foreground sm:text-4xl"
            id={id ? `${id}-title` : undefined}
          >
            {title}
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted sm:text-base">
            {description}
          </p>
        </div>
        <Link
          href={actionHref}
          className="inline-flex min-h-10 shrink-0 items-center self-start rounded-full px-4 text-sm font-semibold text-brand transition hover:bg-soft sm:self-auto"
        >
          {actionLabel}
          <span aria-hidden="true" className="ml-2">
            →
          </span>
        </Link>
      </div>
      <ProductGrid label={title} products={products} />
    </section>
  );
}
