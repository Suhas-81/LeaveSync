import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RequireSignIn, signOut, useUser } from "@/lib/auth";
import { LayoutDashboard, Send } from "@/lib/icons";
import { CalendarCheck, CalendarDays, ClipboardCheck, History as HistoryIcon, LogOut, UserRound } from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Link, Navigate, Outlet, Routes, Route } from "react-router-dom";
import Dashboard from "./pages/Dashboard";
import NotFound from "./pages/NotFound";
import SignIn from "./pages/SignIn";
import Settings from "./pages/Settings";
import Requests from "./pages/Requests";
import Approvals from "./pages/Approvals";
import History from "./pages/History";
import Calendar from "./pages/Calendar";

const queryClient = new QueryClient();

const navItems = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Leave requests", href: "/requests", icon: Send },
  { label: "Calendar", href: "/calendar", icon: CalendarDays },
];

const managerNavItem = { label: "Approvals", href: "/approvals", icon: ClipboardCheck };

const ManagerOnly = ({ children }: { children: ReactNode }) => {
  const user = useUser();
  return user?.role === "manager" ? <>{children}</> : <Navigate to="/" replace />;
};

const ProfileMenu = () => {
  const user = useUser();
  if (!user) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="rounded-full" aria-label="Profile menu">
          <UserRound className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="space-y-0.5">
          <p className="truncate font-medium">{user.name}</p>
          <p className="text-xs font-normal text-muted-foreground">{user.role === "manager" ? "Manager" : "Employee"}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="gap-2 px-2 py-1.5">
          <Link to="/history">
            <HistoryIcon className="size-4 shrink-0" />
            History
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()} className="gap-2 px-2 py-1.5">
          <LogOut className="size-4 shrink-0" />
          Logout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const AppFrame = () => {
  const user = useUser();
  const nav = user?.role === "manager" ? [...navItems, managerNavItem] : navItems;
  return (
    <AppShell
      layout="topbar"
      appName="LeaveSync"
      logo={<CalendarCheck className="size-5 text-primary" />}
      nav={nav}
      topBar={<ProfileMenu />}
    >
      <Outlet />
    </AppShell>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<SignIn />} />
          <Route
            element={
              <RequireSignIn>
                <AppFrame />
              </RequireSignIn>
            }
          >
            <Route path="/" element={<Dashboard />} />
            <Route path="/requests" element={<Requests />} />
            <Route
              path="/approvals"
              element={
                <ManagerOnly>
                  <Approvals />
                </ManagerOnly>
              }
            />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/history" element={<History />} />
            <Route
              path="/settings"
              element={
                <ManagerOnly>
                  <Settings />
                </ManagerOnly>
              }
            />
          </Route>
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
