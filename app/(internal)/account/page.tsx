import type { Metadata } from "next";
import { AccountSettings } from "@/components/account-settings";
import { PageHeader } from "@/components/page-header";
import { requireStaff } from "@/lib/auth";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const { supabase, profile } = await requireStaff();
  const { data: calendarToken } = await supabase.rpc("my_calendar_feed_token");
  return (
    <div className="space-y-6">
      <PageHeader title="My account" />
      <AccountSettings profile={profile} calendarToken={calendarToken as string | null} />
    </div>
  );
}
