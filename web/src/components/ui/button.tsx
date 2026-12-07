import * as React from "react";
import { cn } from "@/lib/format";

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg" | "icon";

const BASE_CLASSES =
  "pressable inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium rounded-[3px] text-sm cursor-pointer disabled:pointer-events-none disabled:opacity-40 select-none shrink-0";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-oxblood-btn text-oxblood-btn-text hover:bg-oxblood-btn-hover hover:-translate-y-[1px] hover:shadow-[0_8px_22px_var(--btn-primary-shadow)] border border-oxblood-btn",
  secondary:
    "bg-paper-lift text-ink border border-ink/20 hover:border-oxblood/55 hover:text-oxblood",
  outline:
    "bg-transparent text-ink border border-ink/18 hover:bg-linen/70 hover:border-ink/35",
  ghost:
    "bg-transparent text-ink-subtle border border-transparent hover:bg-linen/65 hover:text-ink",
  danger:
    "bg-crimson/10 text-crimson border border-crimson/35 hover:bg-crimson/18",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-9 px-4 text-sm",
  lg: "h-11 px-5 text-sm tracking-[0.01em]",
  icon: "h-8 w-8 p-0",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(BASE_CLASSES, VARIANT_CLASSES[variant], SIZE_CLASSES[size], className)}
      {...props}
    />
  )
);
Button.displayName = "Button";
