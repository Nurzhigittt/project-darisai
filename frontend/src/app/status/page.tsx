import type { Metadata } from "next";

import { StatusScreen } from "@/features/status/status-screen";

// Technical monitoring page: reachable by direct URL only, not linked from navigation.
export const metadata: Metadata = { title: "System status", robots: { index: false, follow: false } };

export default function StatusPage() {
  return <StatusScreen />;
}
