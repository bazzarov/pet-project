import * as React from "react";
import { cn } from "@/lib/utils";

type AlertVariant = "default" | "destructive" | "success" | "warning";

const ALERT_VARIANTS: Record<AlertVariant, string> = {
  default: "border-border bg-zinc-900/70 text-foreground",
  destructive: "border-red-500/40 bg-red-950/40 text-red-200",
  success: "border-emerald-500/40 bg-emerald-950/40 text-emerald-200",
  warning: "border-amber-500/40 bg-amber-950/40 text-amber-200",
};

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
}

export function Alert({ className, variant = "default", ...props }: AlertProps) {
  return (
    <div
      role="alert"
      data-slot="alert"
      className={cn("rounded-lg border p-4 text-sm", ALERT_VARIANTS[variant], className)}
      {...props}
    />
  );
}

export function AlertTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h5 className={cn("mb-1 font-medium leading-none", className)} {...props} />;
}

export function AlertDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <div className={cn("text-xs opacity-90", className)} {...props} />;
}
