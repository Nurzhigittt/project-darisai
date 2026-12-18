import type { Metadata } from "next";

import { AllCardsScreen } from "@/features/gapcards/all-cards-screen";

export const metadata: Metadata = { title: "All cards", robots: { index: false, follow: false } };

export default function AllCardsPage() {
  return <AllCardsScreen />;
}
