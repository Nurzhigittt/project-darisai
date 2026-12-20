import type { Metadata } from "next";

import { GroupsScreen } from "@/features/groups/groups-screen";

export const metadata: Metadata = { title: "Groups" };

export default function GroupsPage() {
  return <GroupsScreen />;
}
