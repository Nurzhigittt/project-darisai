"use client";

import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { useI18n } from "@/lib/i18n";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="app-page grid place-items-center px-4 py-10 sm:px-6">
      <main id="main" className="app-hero w-full max-w-xl">
        <ErrorState
          title={t("page.error.title")}
          body={t("page.error.body")}
          action={<Button onClick={reset}>{t("common.retry")}</Button>}
        />
      </main>
    </div>
  );
}
