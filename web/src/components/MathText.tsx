import type { ReactNode } from "react";
import { cn } from "@/lib/format";

/**
 * Editorial inline superscript/subscript helpers using native ASCII Archivo glyphs.
 * Avoids Google Fonts' latin unicode-range gap (U+2070-2089) where ¹²³ render in
 * Archivo while ⁰⁴⁵⁶⁷⁸⁹ and ₁₂ silently fall back to mismatched system fonts.
 */
export function Sup({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <sup
      className={cn(
        "text-[0.70em] leading-none relative -top-[0.42em] align-baseline ml-[0.5px]",
        className
      )}
    >
      {children}
    </sup>
  );
}

export function Sub({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <sub
      className={cn(
        "text-[0.72em] leading-none relative top-[0.20em] align-baseline",
        className
      )}
    >
      {children}
    </sub>
  );
}

export function Pow2({
  exp,
  approx = false,
  suffix,
  className,
}: {
  exp: number;
  approx?: boolean;
  suffix?: string;
  className?: string;
}) {
  return (
    <span className={cn("tabular whitespace-nowrap", className)}>
      {approx ? "~" : ""}2<Sup>{exp}</Sup>
      {suffix ? ` ${suffix}` : ""}
    </span>
  );
}
