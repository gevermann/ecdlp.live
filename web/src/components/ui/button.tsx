import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/format";

const buttonVariants = cva(
  "pressable inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium rounded-[4px] text-sm cursor-pointer disabled:pointer-events-none disabled:opacity-45 select-none shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-[#B8FF00] text-[#070809] font-semibold hover:bg-[#C9FF3A] border border-[#B8FF00]",
        secondary:
          "bg-[#141917] text-[#EEF2ED] border border-[#36423C] hover:bg-[#1B221F] hover:border-[#4B5C53]",
        outline:
          "bg-transparent text-[#EEF2ED] border border-[#232B27] hover:bg-[#141917] hover:border-[#36423C]",
        ghost:
          "bg-transparent text-[#9CA9A0] border border-transparent hover:bg-[#141917] hover:text-[#EEF2ED]",
        danger:
          "bg-[#FF3B3B]/15 text-[#FF6B6B] border border-[#FF3B3B]/50 hover:bg-[#FF3B3B]/25",
      },
      size: {
        sm: "h-8 px-2.5 text-xs",
        md: "h-9 px-3.5 text-sm",
        lg: "h-10 px-4 text-sm",
        icon: "h-8 w-8 p-0",
      },
    },
    defaultVariants: {
      variant: "secondary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
);
Button.displayName = "Button";
