import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";

export const metadata: Metadata = {
  title: "About Sarvify | A marketplace in the making",
  description:
    "Discover Sarvify's mission to make online shopping more thoughtful and bring customers and independent sellers together.",
};

const values = [
  {
    title: "People before process",
    description:
      "Shopping should feel clear and welcoming. We design around the needs of customers and the people behind every independent business.",
  },
  {
    title: "Trust through transparency",
    description:
      "Useful details, straightforward choices, and dependable experiences help people shop with confidence.",
  },
  {
    title: "Room for independent sellers",
    description:
      "A diverse marketplace is stronger when independent sellers have a place to share what they make and offer.",
  },
];

export default function AboutPage() {
  return (
      <main className="flex-1">
        <section className="relative isolate overflow-hidden bg-gradient-to-br from-[#e6f7f9] via-[#f5f8fa] to-[#edf6fa] py-16 sm:py-24">
          <Container className="max-w-5xl">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              About Sarvify
            </p>
            <h1 className="mt-4 max-w-3xl font-editorial text-5xl font-normal tracking-tight text-foreground sm:text-7xl">
              A more thoughtful way to bring people and products together.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-muted">
              Sarvify is building a welcoming online marketplace where
              customers can discover products and independent sellers can
              connect with the people who value them.
            </p>
          </Container>
        </section>

        <section className="py-16 sm:py-20">
          <Container className="grid gap-10 md:grid-cols-[0.8fr_1.2fr] md:gap-16">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                Our story
              </p>
              <h2 className="mt-3 font-editorial text-4xl font-normal tracking-tight text-foreground">
                Built around a simple idea.
              </h2>
            </div>
            <div className="space-y-5 text-lg leading-8 text-muted">
              <p>
                Finding something useful should be easy, and discovering the
                people and businesses behind it should feel just as natural.
                Sarvify began with that idea: make online shopping feel more
                considered, while giving independent sellers room to grow.
              </p>
              <p>
                We are building the marketplace one step at a time—bringing
                together a clear storefront, helpful shopping tools, and a
                growing community of sellers and customers.
              </p>
            </div>
          </Container>
        </section>

        <section className="border-y border-border bg-white py-16 sm:py-20">
          <Container className="grid gap-10 md:grid-cols-[0.8fr_1.2fr] md:gap-16">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                Our mission
              </p>
              <h2 className="mt-3 font-editorial text-4xl font-normal tracking-tight text-foreground">
                Make discovery feel human.
              </h2>
            </div>
            <p className="text-lg leading-8 text-muted">
              Our mission is to make it easier for customers to find products
              they value and for independent sellers to reach them. We want
              every part of the experience—from browsing to buying—to be
              straightforward, thoughtful, and built on trust.
            </p>
          </Container>
        </section>

        <section className="py-16 sm:py-20">
          <Container>
            <div className="mb-9 max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
                What guides us
              </p>
              <h2 className="mt-3 font-editorial text-4xl font-normal tracking-tight text-foreground sm:text-5xl">
                The values behind the marketplace.
              </h2>
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              {values.map((value) => (
                <Card key={value.title} className="p-6 sm:p-7">
                  <h3 className="text-xl font-semibold text-foreground">
                    {value.title}
                  </h3>
                  <p className="mt-3 leading-7 text-muted">
                    {value.description}
                  </p>
                </Card>
              ))}
            </div>
          </Container>
        </section>

        <section className="bg-gradient-to-br from-[#007781] to-brand-ink py-14 text-white sm:py-16">
          <Container className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[#9ee8ef]">
                The Sarvify marketplace
              </p>
              <h2 className="mt-3 font-editorial text-4xl font-normal tracking-tight sm:text-5xl">
                A place for good finds and the people behind them.
              </h2>
              <p className="mt-4 leading-7 text-white/70">
                Explore the storefront and discover what Sarvify sellers have
                to offer.
              </p>
            </div>
            <Link
              href="/products"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-semibold text-brand-ink transition hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Explore products
              <span aria-hidden="true" className="ml-2">
                →
              </span>
            </Link>
          </Container>
        </section>
      </main>
  );
}
