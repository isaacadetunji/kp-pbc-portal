"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Briefcase, Building2, CalendarDays, ClipboardList, Filter, Inbox, Layers, LayoutDashboard, ListChecks, Menu, NotebookTabs, Settings, Users, Bell, UserPlus,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { BrandLogo } from "@/components/brand-logo";
import { cn, initials } from "@/lib/utils";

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

/** Fetches the page as soon as the mouse is on the link, so the click feels immediate. */
function HoverLink(props: React.ComponentProps<typeof Link>) {
  const [near, setNear] = useState(false);
  return <Link {...props} prefetch={near ? true : null} onMouseEnter={() => setNear(true)} onFocus={() => setNear(true)} onTouchStart={() => setNear(true)} />;
}

export interface NavUser { name: string; detail: string }

function NavLinks({ access, counts, user, onNavigate }: { access: NavAccess; counts: Record<string, number>; user: NavUser; onNavigate?: () => void }) {
  const admin = ADMIN.filter((a) => access[a.area]);
  const path = usePathname();
  const heading = "mb-1 px-3 text-xs font-semibold text-sidebar-muted/70";
  const link = (n: NavItem) => {
    const active = path === n.href || (!n.exact && path.startsWith(`${n.href}/`));
    const count = counts[n.href];
    return (
      <HoverLink
        key={n.href}
        href={n.href}
        onClick={onNavigate}
        className={cn(
          "relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium text-sidebar-muted transition-colors hover:bg-white/[0.06] hover:text-white",
          active &&
            "bg-sidebar-active font-semibold text-white hover:bg-sidebar-active before:absolute before:top-1.5 before:bottom-1.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-brand-blue",
        )}
        aria-current={active ? "page" : undefined}
      >
        <n.icon className="size-[18px] shrink-0" />
        {n.label}
        {count ? <span aria-hidden className="ml-auto rounded-full bg-white/[0.12] px-2 text-[11px] leading-5 font-semibold tabular text-white/85">{count}</span> : null}
      </HoverLink>
    );
  };
  return (
    <>
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-4">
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
    </nav>
    <Link href="/account" onClick={onNavigate} aria-label="My account" className="flex items-center gap-3 border-t border-white/10 px-4 py-3 transition-colors hover:bg-white/[0.06]">
      <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{initials(user.name)}</span>
      <span className="min-w-0 leading-tight"><span className="block truncate text-[13px] font-semibold text-white">{user.name}</span><span className="block truncate text-xs text-sidebar-muted">{user.detail}</span></span>
    </Link>
    </>
  );
}

function Brand({ firm, portal, logoUrl }: { firm: string; portal: string; logoUrl: string | null }) {
  return (
    <Link href="/dashboard" className="flex flex-col gap-2 px-5 pt-5 pb-5">
      <span className="inline-flex w-fit rounded-md bg-white px-2.5 py-1.5 shadow-xs">
        <BrandLogo logoUrl={logoUrl} firm={firm} className="h-6" />
      </span>
      <span className="text-xs font-medium text-sidebar-muted">{portal}</span>
    </Link>
  );
}

export function AppSidebar({ access, counts, user, firm, portal, logoUrl }: { access: NavAccess; counts: Record<string, number>; user: NavUser; firm: string; portal: string; logoUrl: string | null }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-linear-to-b from-[var(--sidebar-top)] to-sidebar text-sidebar-foreground lg:flex">
      <Brand firm={firm} portal={portal} logoUrl={logoUrl} />
      <NavLinks access={access} counts={counts} user={user} />
    </aside>
  );
}

export function MobileNav({ access, counts, user, firm, portal, logoUrl }: { access: NavAccess; counts: Record<string, number>; user: NavUser; firm: string; portal: string; logoUrl: string | null }) {
  return (
    <Sheet>
      <SheetTrigger className="rounded-md p-2 hover:bg-muted lg:hidden" aria-label="Open navigation">
        <Menu className="size-5" />
      </SheetTrigger>
      <SheetContent side="left" className="flex flex-col bg-sidebar p-0 text-sidebar-foreground [&>button:last-child]:text-sidebar-muted [&>button:last-child]:hover:bg-sidebar-active [&>button:last-child]:hover:text-sidebar-foreground">
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <Brand firm={firm} portal={portal} logoUrl={logoUrl} />
        <NavLinks access={access} counts={counts} user={user} />
      </SheetContent>
    </Sheet>
  );
}
