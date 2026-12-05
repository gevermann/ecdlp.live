import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/format";

const buttonVariants = cva(
  "pressable inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium rounded-[3px] text-sm cursor-pointer disabled:pointer-events-none disabled:opacity-40 select-none shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-[#6D2222] text-[#F4EFE6] hover:bg-[#561919] hover:-translate-y-[1px] hover:shadow-[0_8px_22px_rgba(79,24,24,0.18)] border border-[#6D2222]",
        secondary:
          "bg-[#FAF7F1] text-[#1B1414] border border-[#1B1414]/20 hover:border-[#6D2222]/55 hover:text-[#6D2222]",
        outline:
          "bg-transparent text-[#1B1414] border border-[#1B1414]/18 hover:bg-[#EBE3D5]/70 hover:border-[#1B1414]/35",
        ghost:
          "bg-transparent text-[#5E504C] border border-transparent hover:bg-[#EBE3D5]/65 hover:text-[#1B1414]",
        danger:
          "bg-[#A61C1C]/10 text-[#A61C1C] border border-[#A61C1C]/35 hover:bg-[#A61C1C]/18",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-9 px-4 text-sm",
        lg: "h-11 px-5 text-sm tracking-[0.01em]",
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
