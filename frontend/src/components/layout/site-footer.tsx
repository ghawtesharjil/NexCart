import Link from "next/link";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Container } from "@/components/ui/container";

const footerLinks = [
  { href: "/#top", label: "Home" },
  { href: "/products", label: "Products" },
  { href: "/about", label: "About Sarvify" },
  { href: "/register", label: "Join Sarvify" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/shipping", label: "Shipping & Delivery" },
  { href: "/returns-policy", label: "Returns, Refunds & Payments" },
  { href: "mailto:support@sarvify.in", label: "Contact Support" },
];

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-white/10 bg-brand-ink py-12 text-white sm:py-14">
      <Container className="grid gap-8 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="max-w-md">
          <Link
            href="/#top"
            aria-label="Sarvify home"
            className="inline-flex rounded-sm"
          >
            <BrandLogo inverse size="footer" />
          </Link>
          <p className="mt-3 text-sm leading-6 text-white/65">
            A marketplace bringing customers and independent sellers together.
          </p>
        </div>
        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap gap-x-6 gap-y-3 sm:justify-end"
        >
          {footerLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-sm text-sm text-white/70 transition hover:text-white"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <p className="border-t border-white/15 pt-5 text-xs text-white/55 sm:col-span-2">
          © Sarvify · All rights reserved
        </p>
      </Container>
    </footer>
  );
}
