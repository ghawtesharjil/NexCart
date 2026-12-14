import Image from "next/image";

interface BrandLogoProps {
  inverse?: boolean;
  size?: "header" | "footer";
}

export function BrandLogo({
  inverse = false,
  size = "header",
}: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="relative block h-12 w-10 shrink-0 overflow-hidden"
      >
        <Image
          src="/sarvify-logo.jpg"
          alt=""
          width={1024}
          height={1024}
          className="absolute -left-12 -top-[2.0625rem] h-[8.3125rem] w-[8.3125rem] max-w-none"
        />
      </span>
      <span
        className={`font-semibold tracking-tight ${
          size === "footer"
            ? "font-editorial text-2xl"
            : "text-lg"
        } ${inverse ? "text-white" : "text-brand-ink"}`}
      >
        Sarvify
      </span>
    </span>
  );
}
