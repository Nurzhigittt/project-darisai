"use client";

import Link from "next/link";

import { AppHeader } from "@/components/app-header";
import { DocumentTitle } from "@/components/document-title";
import { buttonClasses } from "@/components/ui/button";
import { useSignedIn } from "@/lib/hooks/use-signed-in";
import { useI18n } from "@/lib/i18n";

export function NotFoundContent() {
  const { t } = useI18n();
  const signedIn = useSignedIn();
  return (
    // The same header as every page, so a wrong link still leaves the way home and the sections in place.
    <div className="app-page flex min-h-dvh flex-col">
      <DocumentTitle titleKey="meta.notFound" />
      {signedIn ? <AppHeader variant="professor" /> : <AppHeader variant="public" />}
      <main id="main" className="mx-auto grid w-full max-w-xl flex-1 content-center px-4 py-10 text-center sm:px-6">
        <h1 className="type-page-title">{t("page.notFound.title")}</h1>
        <p className="mt-3 leading-7 text-muted">{t("page.notFound.body")}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          {signedIn ? (
            <Link href="/lectures" className={buttonClasses({ size: "lg" })}>{t("shell.nav.myLectures")}</Link>
          ) : (
            <>
              <Link href="/" className={buttonClasses({ size: "lg" })}>{t("page.notFound.home")}</Link>
              <Link href="/#join" className={buttonClasses({ variant: "secondary", size: "lg" })}>{t("page.notFound.join")}</Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
