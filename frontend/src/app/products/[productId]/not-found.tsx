import Link from "next/link";
import { Container } from "@/components/ui/container";
import { EmptyState } from "@/components/ui/empty-state";

export default function ProductNotFoundPage() {
  return (
    <main className="flex-1 py-12 sm:py-16">
      <Container className="max-w-6xl">
        <div className="grid gap-6">
          <EmptyState
            title="Product not found"
            description="This product may no longer be available, or its link may be incorrect."
          />
          <Link
            className="justify-self-start rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            href="/products"
          >
            Back to products
          </Link>
        </div>
      </Container>
    </main>
  );
}
