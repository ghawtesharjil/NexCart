import { Container } from "@/components/ui/container";
import { Card } from "@/components/ui/card";
import Link from "next/link";
import { ProductCatalog } from "@/components/products/product-catalog";

function NexCartMark({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-xl font-bold tracking-tight text-white shadow-lg shadow-brand/20 ${className}`}
    >
      N
    </span>
  );
}

export default function Home() {
  return (
      <main id="top" className="flex-1">
        <section className="relative isolate overflow-hidden pb-20 pt-16 sm:pb-28 sm:pt-24 lg:pb-32 lg:pt-28">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-36 -top-32 -z-10 h-[30rem] w-[30rem] rounded-full bg-[#dceee2] blur-3xl sm:right-0"
          />
          <Container className="grid items-center gap-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20">
            <div className="max-w-2xl">
              <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#d6e8dc] bg-white/80 px-4 py-2 text-sm font-semibold text-brand">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-brand"
                />
                A marketplace in the making
              </p>
              <h1 className="text-5xl font-semibold leading-[1.08] tracking-[-0.055em] text-foreground sm:text-6xl lg:text-7xl">
                A more thoughtful way to{" "}
                <span className="text-brand">shop.</span>
              </h1>
              <p className="mt-7 max-w-xl text-lg leading-8 text-muted sm:text-xl">
                NexCart is laying the groundwork for a shopping experience that
                brings customers and independent sellers together.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-4">
                <a
                  href="#catalogue"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-brand/15 transition hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  Explore the storefront
                  <span aria-hidden="true" className="ml-2">
                    →
                  </span>
                </a>
                <Link
                  href="/about"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  Discover NexCart
                </Link>
              </div>
              <p className="mt-5 text-sm text-muted">
                A fresh foundation, with more to come.
              </p>
            </div>

            <div
              aria-label="NexCart brand illustration"
              className="relative mx-auto w-full max-w-lg"
              role="img"
            >
              <div
                aria-hidden="true"
                className="absolute -left-7 top-12 h-24 w-24 rounded-full bg-[#d5eadc]"
              />
              <div
                aria-hidden="true"
                className="absolute -right-4 bottom-9 h-32 w-32 rounded-full bg-[#e6eddc]"
              />
              <Card className="relative overflow-hidden border-white/80 p-8 shadow-[0_30px_90px_-38px_rgba(27,65,47,0.28)] sm:p-11">
                <div
                  aria-hidden="true"
                  className="absolute -right-14 -top-14 h-48 w-48 rounded-full border-[32px] border-soft"
                />
                <div className="relative">
                  <NexCartMark className="h-16 w-16 rounded-[1.35rem] text-2xl" />
                  <p className="mt-10 text-sm font-semibold uppercase tracking-[0.18em] text-brand">
                    Welcome to
                  </p>
                  <p className="mt-2 text-4xl font-semibold tracking-[-0.05em] text-foreground sm:text-5xl">
                    NexCart<span className="text-brand">.</span>
                  </p>
                  <p className="mt-4 max-w-xs leading-7 text-muted">
                    One considered step at a time, toward a better way to shop.
                  </p>
                  <div
                    aria-hidden="true"
                    className="mt-10 flex items-center gap-2"
                  >
                    <span className="h-1.5 w-10 rounded-full bg-brand" />
                    <span className="h-1.5 w-5 rounded-full bg-[#c9d9cf]" />
                    <span className="h-1.5 w-5 rounded-full bg-[#c9d9cf]" />
                  </div>
                </div>
              </Card>
            </div>
          </Container>
        </section>

        <section id="catalogue" className="scroll-mt-24 pb-20 sm:pb-28">
          <Container>
            <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                  The storefront
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                  Explore the catalogue
                </h2>
              </div>
              <p className="max-w-md leading-7 text-muted">
                Discover products available from NexCart sellers.
              </p>
            </div>

            <ProductCatalog limit={4} />

            <div className="mt-8 flex justify-center">
              <Link
                href="/products"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-surface px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                View all products
                <span aria-hidden="true" className="ml-2">
                  →
                </span>
              </Link>
            </div>
          </Container>
        </section>

        <section
          id="about"
          className="scroll-mt-24 border-y border-border bg-white py-16 sm:py-20"
        >
          <Container className="grid gap-8 md:grid-cols-[0.8fr_1.2fr] md:items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                Made for what&apos;s next
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                A simpler starting point.
              </h2>
            </div>
            <div>
              <p className="max-w-2xl text-lg leading-8 text-muted">
                NexCart is building a thoughtful marketplace that brings
                customers and independent sellers together through clear,
                welcoming shopping experiences.
              </p>
              <Link
                href="/about"
                className="mt-5 inline-flex font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
              >
                Read our story
                <span aria-hidden="true" className="ml-2">
                  →
                </span>
              </Link>
            </div>
          </Container>
        </section>
      </main>
  );
}
