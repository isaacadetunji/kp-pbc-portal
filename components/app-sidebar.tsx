"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Briefcase, Building2, CalendarDays, ClipboardList, Filter, Inbox, Layers, LayoutDashboard, ListChecks, Menu, NotebookTabs, Settings, Users, Bell, UserCog, UserPlus,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { BrandLogo } from "@/components/brand-logo";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; exact?: boolean; area?: keyof NavAccess };

/** Which admin areas the user may open (from Settings > Access; Settings itself is Super admin only). */
export interface NavAccess {
  users: boolean;
  clients: boolean;
  checklist: boolean;
  settings: boolean;
  /** Clients & allocation (fees): planning admins, partners and managers */
  planning: boolean;
  /** Proposal pipeline: as above, or people with a prospect allocated to them */
  proposals: boolean;
}

const DASHBOARD: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/dashboard/clients", label: "Clients & allocation", icon: Building2, area: "planning" },
  { href: "/dashboard/proposals", label: "Proposals", icon: Filter, area: "proposals" },
  { href: "/dashboard/engagements", label: "Engagements", icon: Briefcase },
  { href: "/dashboard/jobs", label: "Job allocation", icon: ListChecks },
  { href: "/dashboard/staff", label: "Staff & leave", icon: UserPlus },
  { href: "/dashboard/teams", label: "Teams", icon: Layers },
];
const BRIDGE: NavItem[] = [
  { href: "/engagements", label: "Client workspace", icon: Inbox },
  { href: "/notifications", label: "Notifications", icon: Bell },
];
const ADMIN: (NavItem & { area: keyof NavAccess })[] = [
  { href: "/admin/users", label: "Users & access", icon: Users, area: "users" },
  { href: "/admin/clients", label: "Client records", icon: NotebookTabs, area: "clients" },
  { href: "/admin/checklist", label: "Master checklist", icon: ClipboardList, area: "checklist" },
  { href: "/admin/settings", label: "Settings", icon: Settings, area: "settings" },
];

function NavLinks({ access, onNavigate }: { access: NavAccess; onNavigate?: () => void }) {
  const admin = ADMIN.filter((a) => access[a.area]);
  const path = usePathname();
  const heading = "mb-1 px-3 text-[11px] font-semibold tracking-wider text-sidebar-muted uppercase";
  const link = (n: NavItem) => {
    const active = path === n.href || (!n.exact && path.startsWith(`${n.href}/`));
    return (
      <Link
        key={n.href}
        href={n.href}
        onClick={onNavigate}
        className={cn(
          "relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-muted transition-colors hover:bg-sidebar-active hover:text-sidebar-foreground",
          active &&
            "bg-sidebar-active font-semibold text-sidebar-foreground before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand-blue",
        )}
        aria-current={active ? "page" : undefined}
      >
        <n.icon className="size-4" />
        {n.label}
      </Link>
    );
  };
  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3">
      <div className={heading}>Dashboard</div>
      {DASHBOARD.filter((n) => !n.area || access[n.area]).map(link)}
      <div className={cn(heading, "mt-5")}>Bridge</div>
      {BRIDGE.map(link)}
      {admin.length ? (
        <>
          <div className={cn(heading, "mt-5")}>Administration</div>
          {admin.map(link)}
        </>
      ) : null}
      <div className="mt-auto pb-4">{link({ href: "/account", label: "My account", icon: UserCog })}</div>
    </nav>
  );
}

function Brand({ firm, portal, logoUrl }: { firm: string; portal: string; logoUrl: string | null }) {
  return (
    <Link href="/dashboard" className="flex flex-col gap-2.5 px-5 pt-6 pb-5">
      <span className="inline-flex w-fit rounded-md bg-white px-2.5 py-1.5 shadow-xs">
        <BrandLogo logoUrl={logoUrl} firm={firm} className="h-6" />
      </span>
      <span className="text-[11px] font-semibold tracking-[0.08em] text-sidebar-muted uppercase">{portal}</span>
    </Link>
  );
}

export function AppSidebar({ access, firm, portal, logoUrl }: { access: NavAccess; firm: string; portal: string; logoUrl: string | null }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground border-r lg:flex">
      <Brand firm={firm} portal={portal} logoUrl={logoUrl} />
      <NavLinks access={access} />
    </aside>
  );
}

export function MobileNav({ access, firm, portal, logoUrl }: { access: NavAccess; firm: string; portal: string; logoUrl: string | null }) {
  return (
    <Sheet>
      <SheetTrigger className="rounded-md p-2 hover:bg-muted lg:hidden" aria-label="Open navigation">
        <Menu className="size-5" />
      </SheetTrigger>
      <SheetContent side="left" className="flex bg-sidebar p-0 text-sidebar-foreground [&>button:last-child]:text-sidebar-muted [&>button:last-child]:hover:bg-sidebar-active [&>button:last-child]:hover:text-sidebar-foreground">
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <Brand firm={firm} portal={portal} logoUrl={logoUrl} />
        <NavLinks access={access} />
      </SheetContent>
    </Sheet>
  );
}
