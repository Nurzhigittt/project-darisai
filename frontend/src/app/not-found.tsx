import type { Metadata } from "next";

import { NotFoundContent } from "@/features/not-found/not-found-content";

// A server title for the 404, so the root layout's home title never shows on it;
// the content then puts it in the reader's language.
export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return <NotFoundContent />;
}
