"use client";

import { useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ProductImage } from "@/components/products/product-image";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { formatProductPrice } from "@/lib/format-product-price";
import type { ProductResponse } from "@/types/product";

const slides = [
  {
    eyebrow: "Discover something different",
    title: "Good finds for the way you live.",
    description:
      "Explore products listed by independent NexCart sellers, with clear details and current prices.",
    action: "Explore products",
    href: "/products",
    accent: "bg-[#eaf4ed]",
    motif: "Find your next favourite.",
  },
  {
    eyebrow: "A marketplace with people behind it",
    title: "Meet the sellers behind the products.",
    description:
      "Browse a growing marketplace built to bring independent sellers and curious shoppers together.",
    action: "Discover NexCart",
    href: "/about",
    accent: "bg-[#f1f2e8]",
    motif: "Shop independent.",
  },
  {
    eyebrow: "Make room for good things",
    title: "Start with what matters to you.",
    description:
      "Choose a category, compare the details and find something that fits your everyday.",
    action: "Browse categories",
    href: "#shop-by-category",
    accent: "bg-[#eaf0f4]",
    motif: "A little closer.",
  },
];

export function HomepageHero({
  featuredProduct,
}: {
  featuredProduct?: ProductResponse;
}) {
  const [activeSlide, setActiveSlide] = useState(0);
  const slide = slides[activeSlide];

  function moveSlide(direction: -1 | 1) {
    setActiveSlide((current) => (current + direction + slides.length) % slides.length);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveSlide(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      moveSlide(1);
    }
  }

  return (
    <section
      aria-label="Featured NexCart collections"
      aria-roledescription="carousel"
      className="relative overflow-hidden border-b border-border"
      onKeyDown={handleKeyDown}
      role="region"
      tabIndex={0}
    >
      <div className={`absolute inset-0 transition-colors ${slide.accent}`} />
      <Container className="relative grid min-h-[34rem] items-center gap-8 py-10 sm:min-h-[37rem] sm:py-14 lg:min-h-[35rem] lg:grid-cols-[1fr_0.85fr] lg:gap-16 lg:py-16">
        <div className="max-w-2xl">
          <div
            aria-label={`Slide ${activeSlide + 1} of ${slides.length}`}
            aria-live="polite"
            aria-roledescription="slide"
            className="min-h-[15rem] sm:min-h-[14rem]"
            role="group"
          >
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              {slide.eyebrow}
            </p>
            <h1 className="mt-4 max-w-xl text-4xl font-semibold leading-[1.08] tracking-[-0.045em] text-foreground sm:text-5xl lg:text-6xl">
              {slide.title}
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-muted sm:text-lg sm:leading-8">
              {slide.description}
            </p>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href={slide.href}
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark"
            >
              {slide.action}
              <span aria-hidden="true" className="ml-2">
                →
              </span>
            </Link>
            <Link
              href="/register"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-border bg-white/70 px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-white"
            >
              Join the marketplace
            </Link>
          </div>

          <div className="mt-8 flex items-center gap-3">
            <Button
              aria-label="Previous featured slide"
              className="h-10 w-10 rounded-full px-0"
              onClick={() => moveSlide(-1)}
              variant="outline"
            >
              <span aria-hidden="true">←</span>
            </Button>
            <div className="flex items-center gap-2" role="group" aria-label="Choose a featured slide">
              {slides.map((item, index) => (
                <button
                  key={item.eyebrow}
                  aria-current={index === activeSlide ? "true" : undefined}
                  aria-label={`Show slide ${index + 1}: ${item.eyebrow}`}
                  className={`h-2.5 rounded-full transition-all ${
                    index === activeSlide
                      ? "w-8 bg-brand"
                      : "w-2.5 bg-brand/25 hover:bg-brand/50"
                  }`}
                  onClick={() => setActiveSlide(index)}
                  type="button"
                />
              ))}
            </div>
            <Button
              aria-label="Next featured slide"
              className="h-10 w-10 rounded-full px-0"
              onClick={() => moveSlide(1)}
              variant="outline"
            >
              <span aria-hidden="true">→</span>
            </Button>
            <span className="ml-1 text-xs font-medium text-muted">
              {activeSlide + 1} / {slides.length}
            </span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[28rem]">
          <div
            aria-hidden="true"
            className="absolute -left-7 top-8 h-20 w-20 rounded-full border-[16px] border-white/60"
          />
          <div
            aria-hidden="true"
            className="absolute -bottom-5 -right-4 h-28 w-28 rounded-full bg-brand/10"
          />
          <div className="relative rounded-[2rem] border border-white/80 bg-white p-3 shadow-[0_30px_70px_-44px_rgba(23,36,31,0.5)] sm:p-4">
            {featuredProduct ? (
              <>
                <ProductImage
                  alt={featuredProduct.name}
                  imageUrl={featuredProduct.image_url}
                  sizes="(min-width: 1024px) 40vw, 90vw"
                  className="aspect-[4/3] w-full rounded-[1.5rem]"
                />
                <div className="flex items-center justify-between gap-4 px-2 py-4 sm:px-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.13em] text-brand">
                      From the catalog
                    </p>
                    <p className="mt-1 truncate font-semibold text-foreground">
                      {featuredProduct.name}
                    </p>
                  </div>
                  <p className="shrink-0 font-semibold text-foreground">
                    {formatProductPrice(featuredProduct.price)}
                  </p>
                </div>
              </>
            ) : (
              <div className="flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-[1.5rem] bg-soft p-6 sm:p-8">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand text-lg font-bold text-white">
                  N
                </span>
                <p className="max-w-xs text-3xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">
                  {slide.motif}
                </p>
                <p className="text-sm font-medium text-muted">
                  NexCart · independent marketplace
                </p>
              </div>
            )}
          </div>
        </div>
      </Container>
    </section>
  );
}
