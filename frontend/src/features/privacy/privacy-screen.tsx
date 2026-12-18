"use client";



import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type PrivacyManifest } from "@/lib/api/client";
import { useApiResource } from "@/lib/hooks/use-api-resource";
import { useI18n } from "@/lib/i18n";

const PLAIN_SECTIONS = [
  { id: "not", title: "privacy.plain.notTitle", items: ["privacy.plain.not1", "privacy.plain.not2", "privacy.plain.not3"] },
  { id: "keep", title: "privacy.plain.keepTitle", items: ["privacy.plain.keep1", "privacy.plain.keep2", "privacy.plain.keep3"] },
  { id: "time", title: "privacy.plain.timeTitle", items: ["privacy.plain.time1", "privacy.plain.time2", "privacy.plain.time3"] },
  { id: "see", title: "privacy.plain.seeTitle", items: ["privacy.plain.see1", "privacy.plain.see2"] },
  { id: "limits", title: "privacy.plain.limitTitle", items: ["privacy.plain.limit1", "privacy.plain.limit2"] },
] as const;

function ManifestList({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="min-w-0">
      <h3 className="text-base font-semibold">{title}</h3>
      <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted marker:text-primary/60">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </section>
  );
}

const loadManifest = (): Promise<PrivacyManifest> => api.getPrivacyManifest();

export function PrivacyScreen() {
  const { t } = useI18n();
  const { data: manifest, loading, error, reload } = useApiResource(loadManifest);

  return (
    <div className="app-page">
      <SiteHeader current="privacy" />
      <main id="main" className="container-page py-8 sm:py-12">
        <div className="app-hero">
          <h1 className="type-page-title max-w-3xl">
            {t("privacy.title")}
          </h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-muted">{t("privacy.intro")}</p>
        </div>

        <div className="mt-10 border-t border-border">
          {PLAIN_SECTIONS.map(({ id, title, items }) => (
            <section key={id} aria-labelledby={`privacy-${id}`} className="grid gap-3 border-b border-border py-7 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-10">
              <h2 id={`privacy-${id}`} className="text-xl font-semibold leading-7">{t(title)}</h2>
              <ul className="max-w-[65ch] space-y-3 text-base leading-7">
                {items.map((item) => <li key={item}>{t(item)}</li>)}
              </ul>
            </section>
          ))}
        </div>

        <details className="app-panel mt-10 min-w-0 px-5 py-5 sm:px-7">
          <summary className="min-h-11 cursor-pointer content-center text-lg font-semibold">{t("privacy.technical")}</summary>
          <p className="mt-2 text-sm text-muted">{t("privacy.technicalNote")}</p>
          {loading ? (
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              <Skeleton className="h-40" />
              <Skeleton className="h-40" />
            </div>
          ) : error || !manifest ? (
            <div className="mt-6">
              <ErrorState
                title={t("privacy.unavailable")}
                body={t("errors.network")}
                action={<Button onClick={() => void reload()}>{t("common.retry")}</Button>}
              />
            </div>
          ) : (
            <div lang="en">
              <p className="mt-6 text-sm font-semibold leading-7">{manifest.summary}</p>
              <div className="mt-6 grid gap-x-10 gap-y-8 md:grid-cols-2">
                <ManifestList title={t("privacy.notCollected")} items={manifest.not_collected} />
                <ManifestList title={t("privacy.limitations")} items={manifest.privacy_limitations} />
                <ManifestList title={t("privacy.retention")} items={manifest.retention} />
                <ManifestList title={t("privacy.verification")} items={manifest.verification} />
              </div>

              <h3 className="mt-10 text-lg font-semibold">{t("privacy.credentials")}</h3>
              <dl className="mt-3 divide-y divide-border border-y border-border">
                {manifest.temporary_credentials.map((credential) => (
                  <div key={credential.name} className="grid gap-1 py-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:gap-6">
                    <dt className="font-semibold">{credential.name}<span className="mt-1 block text-xs font-normal text-muted">{credential.lifetime}</span></dt>
                    <dd className="text-sm leading-6 text-muted">{credential.storage} {credential.notes}</dd>
                  </div>
                ))}
              </dl>

              <h3 className="mt-10 text-lg font-semibold">{t("privacy.collected")}</h3>
              <div className="mt-3 divide-y divide-border border-y border-border">
                {manifest.tables.map((table) => (
                  <details key={table.name} className="min-w-0 py-3">
                    <summary className="min-h-11 cursor-pointer content-center break-words leading-7">
                      <span className="font-mono text-sm text-primary">{table.name}</span>
                      <span className="ml-3 text-sm text-muted">{table.purpose}</span>
                    </summary>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="text-muted">
                          <tr>
                            <th scope="col" className="py-1 pr-4 font-semibold">{t("privacy.column")}</th>
                            <th scope="col" className="py-1 pr-4 font-semibold">{t("privacy.type")}</th>
                            <th scope="col" className="py-1 font-semibold">{t("privacy.nullable")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {table.columns.map((column) => (
                            <tr key={column.name} className="border-t border-border/70">
                              <td className="py-1.5 pr-4 font-mono">{column.name}</td>
                              <td className="py-1.5 pr-4">{column.type}</td>
                              <td className="py-1.5">{t(column.nullable ? "privacy.yes" : "privacy.no")}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                ))}
              </div>

              <p className="mt-6 break-words text-xs leading-6 text-muted">
                {t("privacy.version", { version: manifest.version, fields: (manifest.allowlisted_personal_fields ?? []).join(", ") || "—" })}
              </p>
            </div>
          )}
        </details>
      </main>
      <SiteFooter />
    </div>
  );
}
