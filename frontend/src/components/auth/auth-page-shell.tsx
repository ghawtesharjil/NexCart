import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Container } from "@/components/ui/container";

interface AuthPageShellProps {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
}

export function AuthPageShell({
  children,
  description,
  eyebrow,
  title,
}: AuthPageShellProps) {
  return (
      <main className="flex flex-1 items-center py-12 sm:py-16">
        <Container>
          <Card className="mx-auto max-w-xl p-6 sm:p-10">
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-brand">
              {eyebrow}
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 leading-7 text-muted">{description}</p>
            <div className="mt-8">{children}</div>
          </Card>
        </Container>
      </main>
  );
}
