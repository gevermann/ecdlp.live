import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/format";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#1B1414]/55" />
    <DialogPrimitive.Content
      ref={ref}
      style={{ backgroundColor: "#FAF7F1" }}
      className={cn(
        "animate-reveal fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-2xl max-h-[86vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[4px] border border-[#1B1414]/15 bg-[#FAF7F1] p-6 sm:p-8 text-[#1B1414] shadow-[0_24px_64px_rgba(27,20,20,0.22)]",
        className
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close
        aria-label="Close dialog"
        className="pressable absolute right-5 top-5 inline-flex h-8 w-8 items-center justify-center rounded-[3px] text-[#5E504C] hover:bg-[#EBE3D5] hover:text-[#1B1414] cursor-pointer"
      >
        <X className="h-4 w-4" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
DialogContent.displayName = "DialogContent";

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "font-display text-2xl font-semibold uppercase tracking-[0.01em] text-[#1B1414] pr-8",
      className
    )}
    {...props}
  />
));
DialogTitle.displayName = "DialogTitle";

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-[#5E504C] mt-1.5 leading-relaxed", className)}
    {...props}
  />
));
DialogDescription.displayName = "DialogDescription";
