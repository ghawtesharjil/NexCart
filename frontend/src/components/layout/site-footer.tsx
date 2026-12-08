import Link from "next/link";
import { Container } from "@/components/ui/container";

const footerLinks = [
  { href: "/#top", label: "Home" },
  { href: "/products", label: "Products" },
  { href: "/about", label: "About NexCart" },
  { href: "/register", label: "Join NexCart" },
];

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-white/10 bg-[#14251e] py-10 text-white sm:py-12">
      <Container className="grid gap-8 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="max-w-md">
          <Link
            href="/#top"
            className="rounded-sm text-xl font-semibold tracking-tight"
          >
            NexCart<span className="text-[#8bd2a7]">.</span>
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
              className="rounded-sm text-sm text-white/75 transition hover:text-white"
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <p className="text-xs text-white/50 sm:col-span-2">
          © NexCart. All rights reserved.
        </p>
      </Container>
    </footer>
  );
}
