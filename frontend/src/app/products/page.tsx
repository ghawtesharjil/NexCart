import { Suspense } from "react";
import Link from "next/link";
import { Container } from "@/components/ui/container";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ProductCatalog } from "@/components/products/product-catalog";

interface ProductsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function ProductListing({
  searchParams,
}: ProductsPageProps) {
  const parameters = await searchParams;
  const query = parameters.q;
  const category = parameters.category;
  const initialQuery = typeof query === "string" ? query : "";
  const initialCategory = typeof category === "string" ? category : "";

  return (
    <ProductCatalog
      key={JSON.stringify([initialCategory, initialQuery])}
      initialCategory={initialCategory}
      initialQuery={initialQuery}
    />
  );
}

function ProductCatalogFallback() {
  return (
    <div
      aria-busy="true"
      className="flex min-h-64 items-center justify-center"
    >
      <LoadingIndicator label="Loading the product catalog..." />
    </div>
  );
}

export default function ProductsPage({
  searchParams,
}: ProductsPageProps) {
  return (
    <main className="flex-1 py-10 sm:py-14">
      <Container>
        <div className="mb-8 max-w-2xl sm:mb-10">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
            The storefront
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Find your next favourite.
          </h1>
          <p className="mt-4 leading-7 text-muted">
            Search and sort live products from active, approved NexCart sellers.
          </p>
          <Link
            className="mt-4 inline-flex text-sm font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            href="/wishlist"
          >
            View saved items
          </Link>
        </div>
        <Suspense fallback={<ProductCatalogFallback />}>
          <ProductListing searchParams={searchParams} />
        </Suspense>
      </Container>
    </main>
  );
}
