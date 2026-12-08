"use client";

import { useEffect, useState } from "react";
import { ProductSection } from "@/components/home/product-section";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { ErrorState } from "@/components/ui/error-state";
import {
  getProductApiErrorMessage,
  getProductCatalog,
} from "@/lib/api/products";
import type { ProductResponse } from "@/types/product";

type RelatedProductsState =
  | { status: "loading" }
  | { status: "loaded"; products: ProductResponse[] }
  | { status: "error"; message: string };

interface RelatedProductsProps {
  category: string;
  currentProductId: number;
}

export function RelatedProducts({
  category,
  currentProductId,
}: RelatedProductsProps) {
  const [state, setState] = useState<RelatedProductsState>({
    status: "loading",
  });
  const [retryVersion, setRetryVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void getProductCatalog(
      { category, page: 1, pageSize: 8, sort: "catalog" },
      controller.signal,
    )
      .then((response) => {
        if (!controller.signal.aborted) {
          setState({
            status: "loaded",
            products: response.items.filter(
              (product) => product.id !== currentProductId,
            ),
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            status: "error",
            message: getProductApiErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, [category, currentProductId, retryVersion]);

  if (state.status === "loading") {
    return null;
  }

  if (state.status === "error") {
    return (
      <section aria-label="Related products" className="py-8 sm:py-12">
        <Container>
          <div className="grid gap-4">
            <ErrorState
              message={state.message}
              title="Related products could not be loaded"
            />
            <Button
              className="justify-self-start"
              onClick={() => {
                setState({ status: "loading" });
                setRetryVersion((version) => version + 1);
              }}
              variant="outline"
            >
              Retry related products
            </Button>
          </div>
        </Container>
      </section>
    );
  }

  if (state.products.length === 0) {
    return null;
  }

  return (
    <Container>
      <ProductSection
        actionHref={`/products?category=${encodeURIComponent(category)}`}
        actionLabel="Browse this category"
        description={`Other current listings in ${category}. These are category matches, not personalized recommendations.`}
        products={state.products.slice(0, 4)}
        title={`More in ${category}`}
      />
    </Container>
  );
}
