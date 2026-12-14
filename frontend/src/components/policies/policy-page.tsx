import type { ReactNode } from "react";
import Link from "next/link";
import { Container } from "@/components/ui/container";

interface PolicyPageProps {
  title: string;
  introduction: string;
  children: ReactNode;
}

interface PolicySectionProps {
  title: string;
  children: ReactNode;
}

export function PolicyPage({
  children,
  introduction,
  title,
}: PolicyPageProps) {
  return (
    <main className="flex-1 py-12 sm:py-16" id="main-content">
      <Container className="max-w-3xl">
        <Link
          href="/"
          className="text-sm font-semibold text-brand hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          Sarvify home
        </Link>
        <header className="mb-9 mt-6">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
            Sarvify policies
          </p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
            {title}
          </h1>
          <p className="mt-4 leading-7 text-muted">{introduction}</p>
        </header>
        <article className="grid gap-8 rounded-3xl border border-border bg-surface p-6 shadow-sm sm:p-9">
          {children}
          <div className="border-t border-border pt-6">
            <p className="text-sm leading-6 text-muted">
              Questions about these policies? Email{" "}
              <a
                className="font-semibold text-brand underline underline-offset-4 hover:text-brand-dark"
                href="mailto:support@sarvify.in"
              >
                support@sarvify.in
              </a>
              . Our expected first response is within 24–48 hours, Monday
              through Saturday (IST).
            </p>
            <nav
              aria-label="Related policies"
              className="mt-5 flex flex-wrap gap-x-5 gap-y-3"
            >
              <Link
                className="text-sm font-semibold text-brand hover:text-brand-dark"
                href="/terms"
              >
                Terms of Service
              </Link>
              <Link
                className="text-sm font-semibold text-brand hover:text-brand-dark"
                href="/privacy"
              >
                Privacy Policy
              </Link>
              <Link
                className="text-sm font-semibold text-brand hover:text-brand-dark"
                href="/shipping"
              >
                Shipping &amp; Delivery
              </Link>
              <Link
                className="text-sm font-semibold text-brand hover:text-brand-dark"
                href="/returns-policy"
              >
                Returns, Refunds &amp; Payments
              </Link>
            </nav>
          </div>
        </article>
      </Container>
    </main>
  );
}

export function PolicySection({ children, title }: PolicySectionProps) {
  return (
    <section className="grid gap-3">
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      <div className="grid gap-3 text-sm leading-7 text-muted">{children}</div>
    </section>
  );
}
