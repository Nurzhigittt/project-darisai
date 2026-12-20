"use client";

import { AppHeader, type PublicSection } from "@/components/app-header";

/** The public pages' header: the shared white bar with Home and My materials. */
export function SiteHeader({ current = null }: { current?: PublicSection | null }) {
  return <AppHeader variant="public" current={current} />;
}
