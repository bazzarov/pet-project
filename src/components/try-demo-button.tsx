"use client";

import { Loader2, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Button, type ButtonProps } from "@/components/ui/button";

interface TryDemoButtonProps extends Omit<ButtonProps, "onClick"> {
  label?: string;
}

export function TryDemoButton({
  label,
  variant = "default",
  size = "default",
  className,
  ...props
}: TryDemoButtonProps) {
  const router = useRouter();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLaunchDemo() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/demo", { method: "POST" });
      const data = (await response.json()) as {
        redirect_to?: string;
        error?: { message?: string };
      };
      if (!response.ok || !data.redirect_to) {
        setError(data.error?.message ?? t.common.demoFallbackError);
        return;
      }
      router.push(data.redirect_to);
      router.refresh();
    } catch {
      setError(t.common.demoNetworkError);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex flex-col gap-1.5">
      <Button
        variant={variant}
        size={size}
        disabled={loading}
        onClick={handleLaunchDemo}
        className={className}
        {...props}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
        {loading ? t.common.provisioningDemo : (label ?? t.common.tryDemo)}
      </Button>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
