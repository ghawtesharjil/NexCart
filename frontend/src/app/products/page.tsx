import { Container } from "@/components/ui/container";
import { ProductCatalog } from "@/components/products/product-catalog";

export default function ProductsPage() {
  return (
      <main className="flex-1 py-12 sm:py-16">
        <Container>
          <div className="mb-9 max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              The storefront
            </p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
              Product catalogue
            </h1>
            <p className="mt-4 leading-7 text-muted">
              Browse products available from NexCart sellers.
            </p>
          </div>
          <ProductCatalog />
        </Container>
      </main>
  );
}
