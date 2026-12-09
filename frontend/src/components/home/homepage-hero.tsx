"use client";

import { useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";

const slides = [
  {
    eyebrow: "Discover something different",
    title: "Good finds for the way you live.",
    description:
      "Explore products listed by independent NexCart sellers, with clear details and current prices.",
    action: "Explore products",
    href: "/products",
    accent: "bg-[#eaf4ed]",
  },
  {
    eyebrow: "A marketplace with people behind it",
    title: "Meet the sellers behind the products.",
    description:
      "Browse a growing marketplace built to bring independent sellers and curious shoppers together.",
    action: "Discover NexCart",
    href: "/about",
    accent: "bg-[#f1f2e8]",
  },
  {
    eyebrow: "Make room for good things",
    title: "Start with what matters to you.",
    description:
      "Choose a category, compare the details and find something that fits your everyday.",
    action: "Browse categories",
    href: "#shop-by-category",
    accent: "bg-[#eaf0f4]",
  },
];

function MarketplaceVisual() {
  return (
    <div
      aria-label="NexCart marketplace highlights"
      className="relative mx-auto w-full max-w-[30rem]"
      role="img"
    >
      <div
        aria-hidden="true"
        className="absolute -inset-x-3 inset-y-4 rotate-[-4deg] rounded-[2rem] bg-[#b9d8c4] sm:-inset-x-5"
      />
      <div className="relative isolate overflow-hidden rounded-[2rem] bg-[#14251e] p-6 text-white shadow-[0_30px_70px_-38px_rgba(23,36,31,0.65)] sm:p-8">
        <div
          aria-hidden="true"
          className="absolute -right-20 -top-24 h-64 w-64 rounded-full border-[34px] border-[#9bd4ad]/15"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-[#9bd4ad]/10 blur-2xl"
        />
        <div className="relative flex items-center justify-between gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-xl font-bold text-[#14251e]">
            N
          </span>
          <span className="rounded-full border border-white/20 px-3 py-1.5 text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-white/75">
            The NexCart marketplace
          </span>
        </div>

        <div className="relative mt-9">
          <p className="text-sm font-semibold text-[#9bd4ad]">
            Independent sellers. Everyday discoveries.
          </p>
          <p className="mt-2 max-w-sm text-3xl font-semibold leading-tight tracking-[-0.035em] sm:text-4xl">
            Good things, from people who care.
          </p>
        </div>

        <div className="relative mt-7 grid grid-cols-2 gap-3 sm:gap-4">
          <div className="rounded-2xl bg-[#eaf4ed] p-4 text-[#19372a] sm:p-5">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#c9e2d0]"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.7"
                viewBox="0 0 24 24"
              >
                <path d="M4 8.5h16l-1.2 11H5.2L4 8.5Z" />
                <path d="M8.5 9V6a3.5 3.5 0 0 1 7 0v3" />
              </svg>
            </span>
            <p className="mt-5 text-sm font-semibold">Find your everyday</p>
            <p className="mt-1 text-xs leading-5 text-[#456451]">
              Useful picks for the way you live
            </p>
          </div>
          <div className="mt-6 rounded-2xl bg-[#f1f2e8] p-4 text-[#414a31] sm:mt-8 sm:p-5">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e0e3ce]"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.7"
                viewBox="0 0 24 24"
              >
                <path d="m3 10 9-7 9 7" />
                <path d="M5 9v11h14V9M9 20v-6h6v6" />
              </svg>
            </span>
            <p className="mt-5 text-sm font-semibold">Shop independent</p>
            <p className="mt-1 text-xs leading-5 text-[#66704e]">
              Meet the sellers behind the finds
            </p>
          </div>
        </div>

        <div className="relative mt-5 flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-4">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#9bd4ad] text-[#14251e]"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              viewBox="0 0 24 24"
            >
              <path d="m5 12 4 4L19 6" />
            </svg>
          </span>
          <div>
            <p className="text-sm font-semibold">Clear details, confident choices</p>
            <p className="mt-1 text-xs leading-5 text-white/65">
              Compare listings and choose what fits you.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HomepageHero() {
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

        <MarketplaceVisual />
      </Container>
    </section>
  );
}
