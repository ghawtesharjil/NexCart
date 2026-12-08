import { Suspense } from "react";
import type { Metadata } from "next";
import { Container } from "@/components/ui/container";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ProductCatalog } from "@/components/products/product-catalog";
import { parseProductCatalogUrlState } from "@/lib/product-catalog-state";

export const metadata: Metadata = {
  title: "Shop Products | NexCart",
  description:
    "Search and browse current products from active, approved NexCart sellers.",
};

interface ProductsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function ProductListing({
  searchParams,
}: ProductsPageProps) {
  const initialState = parseProductCatalogUrlState(await searchParams);

  return (
    <ProductCatalog
      key={JSON.stringify(initialState)}
      initialState={initialState}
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
        <Suspense fallback={<ProductCatalogFallback />}>
          <ProductListing searchParams={searchParams} />
        </Suspense>
      </Container>
    </main>
  );
}
