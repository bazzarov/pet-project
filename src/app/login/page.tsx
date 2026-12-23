import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { TryDemoButton } from "@/components/try-demo-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { getServerI18n } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const { t } = await getServerI18n();
  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="mb-6 flex items-center justify-between">
        <Link href="/">
          <Button variant="ghost" size="sm">
            <ArrowLeft className="h-4 w-4" />
            {t.common.backToHome}
          </Button>
        </Link>
        <LanguageSwitcher />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{t.login.title}</CardTitle>
          <CardDescription>{t.login.description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <LoginForm supabaseConfigured={supabaseConfigured} />
          <Separator />
          <div className="space-y-2 text-center">
            <p className="text-xs text-muted-foreground">{t.login.demoPrompt}</p>
            <TryDemoButton variant="outline" className="w-full" />
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
