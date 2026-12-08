import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container } from "@/components/ui/container";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ProductDetails } from "@/components/products/product-details";
import { RelatedProducts } from "@/components/products/related-products";
import { getProductDetailPageData } from "@/lib/product-detail-page-data";
import type { ProductResponse } from "@/types/product";

interface ProductDetailsPageProps {
  params: Promise<{ productId: string }>;
}

function parseProductId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const productId = Number(value);
  return Number.isSafeInteger(productId) ? productId : null;
}

function getPublicSiteUrl(): URL | undefined {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configuredUrl) {
    return undefined;
  }

  try {
    const url = new URL(configuredUrl);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

function getProductUrl(productId: number, siteUrl: URL | undefined) {
  return siteUrl
    ? new URL(`/products/${productId}`, siteUrl)
    : undefined;
}

function getProductDescription(product: ProductResponse): string {
  const description = product.description?.trim();
  return description
    ? description.slice(0, 300)
    : `View current price and availability for ${product.name} on NexCart.`;
}

function serializeStructuredData(value: object): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function createProductStructuredData(
  product: ProductResponse,
  productUrl: URL | undefined,
) {
  const offer = {
    "@type": "Offer",
    priceCurrency: "INR",
    price: product.price,
    availability:
      product.stock > 0
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
  };

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    ...(product.description?.trim()
      ? { description: product.description.trim() }
      : {}),
    ...(product.image_url ? { image: [product.image_url] } : {}),
    ...(product.category ? { category: product.category } : {}),
    ...(productUrl ? { url: productUrl.toString() } : {}),
    offers: offer,
  };
}

export async function generateMetadata({
  params,
}: ProductDetailsPageProps): Promise<Metadata> {
  const { productId: rawProductId } = await params;
  const productId = parseProductId(rawProductId);
  if (productId === null) {
    return {
      title: "Product not found | NexCart",
      robots: { index: false, follow: true },
    };
  }

  const data = await getProductDetailPageData(productId);
  if (data.status !== "loaded") {
    return {
      title:
        data.status === "not-found"
          ? "Product not found | NexCart"
          : "Product | NexCart",
      description:
        data.status === "not-found"
          ? "This product is no longer available."
          : "Product details from NexCart's current seller catalog.",
      robots: data.status === "not-found" ? { index: false, follow: true } : undefined,
    };
  }

  const productUrl = getProductUrl(productId, getPublicSiteUrl());
  const description = getProductDescription(data.product);
  const image = data.product.image_url
    ? [{ url: data.product.image_url, alt: data.product.name }]
    : undefined;

  return {
    title: `${data.product.name} | NexCart`,
    description,
    ...(productUrl ? { alternates: { canonical: productUrl } } : {}),
    openGraph: {
      type: "website",
      title: `${data.product.name} | NexCart`,
      description,
      ...(productUrl ? { url: productUrl } : {}),
      ...(image ? { images: image } : {}),
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: `${data.product.name} | NexCart`,
      description,
      ...(image ? { images: image.map(({ url }) => url) } : {}),
    },
  };
}

export default function ProductDetailsPage({
  params,
}: ProductDetailsPageProps) {
  return (
    <main className="flex-1 py-8 sm:py-12">
      <Suspense fallback={<ProductDetailsFallback />}>
        <ProductDetailsContent params={params} />
      </Suspense>
    </main>
  );
}

function ProductDetailsFallback() {
  return (
    <Container className="flex min-h-96 max-w-7xl items-center justify-center">
      <LoadingIndicator label="Loading product details..." />
    </Container>
  );
}

async function ProductDetailsContent({ params }: ProductDetailsPageProps) {
  const { productId: rawProductId } = await params;
  const productId = parseProductId(rawProductId);
  if (productId === null) {
    notFound();
  }

  const data = await getProductDetailPageData(productId);
  if (data.status === "not-found") {
    notFound();
  }

  const product = data.status === "loaded" ? data.product : null;
  const productUrl = getProductUrl(productId, getPublicSiteUrl());

  return (
    <>
      <Container className="max-w-7xl">
        <ProductDetails
          initialState={data}
          key={productId}
          productId={String(productId)}
        />
        {product ? (
          <ProductStructuredData
            product={product}
            productUrl={productUrl}
          />
        ) : null}
      </Container>
      {product ? (
        <RelatedProducts
          category={product.category}
          currentProductId={product.id}
        />
      ) : null}
    </>
  );
}

function ProductStructuredData({
  product,
  productUrl,
}: {
  product: ProductResponse;
  productUrl: URL | undefined;
}) {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: serializeStructuredData(
          createProductStructuredData(product, productUrl),
        ),
      }}
      type="application/ld+json"
    />
  );
}
