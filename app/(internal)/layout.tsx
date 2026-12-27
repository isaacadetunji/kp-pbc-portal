import { AppSidebar, MobileNav, type NavAccess } from "@/components/app-sidebar";
import { UnitSwitcher } from "@/components/dashboard/unit-switcher";
import { NotificationBell } from "@/components/notification-bell";
import { StageLabelsProvider } from "@/components/stage-labels";
import { Crumb, QuickFind } from "@/components/top-bar";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserMenu } from "@/components/user-menu";
import { getPermissions, getStageLabels, requireStaff } from "@/lib/auth";
import { APP_ROLE } from "@/lib/constants";
import { getUnitContext } from "@/lib/planning-data";
import { getBrand } from "@/lib/settings";

export default async function InternalLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile } = await requireStaff();
  const [brand, perms, labels, ctx] = await Promise.all([getBrand(), getPermissions(), getStageLabels(), getUnitContext()]);
  /* The layout runs once per visit, not on every click, so these counts are cheap. */
  const head = { count: "exact" as const, head: true };
  const [{ count: prospects }, { count: live }, { count: clients }] = await Promise.all([
    supabase.from("proposals").select("id", head).eq("is_closed", false).is("client_id", null),
    supabase.from("v_engagement_register").select("id", head).not("status", "in", "(completed,archived)"),
    ctx.canViewPlan ? supabase.from("clients").select("id", head).eq("is_active", true) : Promise.resolve({ count: 0 }),
  ]);
  const { count: myProspects } = ctx.canViewPlan || prospects ? { count: 1 } : await supabase.from("proposals").select("id", head);
  const counts = { "/dashboard/clients": clients ?? 0, "/dashboard/proposals": prospects ?? 0, "/dashboard/engagements": live ?? 0 };
  const user = { name: profile.full_name || profile.email, detail: profile.job_title || APP_ROLE[profile.app_role] };
  // Admin areas are shown by permission (Settings > Access); pages guard themselves too.
  const access: NavAccess = {
    users: perms.manage_users,
    clients: perms.manage_clients,
    checklist: perms.manage_checklist,
    settings: perms.isSuperAdmin,
    planning: ctx.canViewPlan,
    proposals: ctx.canViewPlan || Boolean(myProspects),
  };
  return (
    <StageLabelsProvider labels={labels}>
      <div className="flex min-h-dvh">
        <AppSidebar access={access} counts={counts} user={user} firm={brand.firm_name} portal={brand.portal_name} logoUrl={brand.logo_url} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-[60px] items-center gap-2 border-b bg-card/90 px-4 backdrop-blur-md sm:px-6">
            <MobileNav access={access} counts={counts} user={user} firm={brand.firm_name} portal={brand.portal_name} logoUrl={brand.logo_url} />
            <Crumb />
            <div className="flex-1" />
            <QuickFind />
            <UnitSwitcher units={ctx.units} current={ctx.unit?.id ?? null} />
            <ThemeToggle />
            <NotificationBell userId={profile.id} />
            <UserMenu name={profile.full_name} email={profile.email} role={APP_ROLE[profile.app_role]} />
          </header>
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
        </div>
      </div>
    </StageLabelsProvider>
  );
}
