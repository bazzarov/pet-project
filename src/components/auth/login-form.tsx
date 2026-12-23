"use client";

import { Loader2, LogIn, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useI18n } from "@/components/providers/i18n-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface LoginFormProps {
  supabaseConfigured: boolean;
}

export function LoginForm({ supabaseConfigured }: LoginFormProps) {
  const router = useRouter();
  const { t } = useI18n();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "success"; text: string } | null>(
    null,
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!supabaseConfigured) {
      setMessage({
        type: "error",
        text: t.login.notConfiguredSubmitError,
      });
      return;
    }

    setLoading(true);
    setMessage(null);
    try {
      const supabase = createSupabaseBrowserClient();
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
          setMessage({ type: "error", text: error.message });
          return;
        }
        router.push("/workspaces");
        router.refresh();
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) {
          setMessage({ type: "error", text: error.message });
          return;
        }
        if (data.session) {
          router.push("/workspaces");
          router.refresh();
        } else {
          setMessage({
            type: "success",
            text: t.login.signUpConfirmMsg,
          });
        }
      }
    } catch {
      setMessage({ type: "error", text: t.login.authFailed });
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === "signin" ? "default" : "outline"}
          onClick={() => setMode("signin")}
        >
          {t.login.signInTab}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "signup" ? "default" : "outline"}
          onClick={() => setMode("signup")}
        >
          {t.login.signUpTab}
        </Button>
      </div>

      {!supabaseConfigured ? (
        <Alert variant="warning">
          <AlertTitle>{t.login.supabaseMissingTitle}</AlertTitle>
          <AlertDescription>{t.login.supabaseMissingDesc}</AlertDescription>
        </Alert>
      ) : null}

      {message ? (
        <Alert variant={message.type === "error" ? "destructive" : "success"}>
          <AlertDescription>{message.text}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="email">{t.login.emailLabel}</Label>
        <Input
          id="email"
          type="email"
          required
          placeholder="founder@clinic.kz"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">{t.login.passwordLabel}</Label>
        <Input
          id="password"
          type="password"
          required
          minLength={6}
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>

      <Button type="submit" className="w-full" disabled={loading || !supabaseConfigured}>
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : mode === "signin" ? (
          <LogIn className="h-4 w-4" />
        ) : (
          <UserPlus className="h-4 w-4" />
        )}
        {mode === "signin" ? t.login.submitSignIn : t.login.submitSignUp}
      </Button>
    </form>
  );
}
