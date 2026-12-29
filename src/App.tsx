import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { RequireSignIn, signOut, useUser } from "@/lib/auth";
import { LayoutDashboard, LogOut, Settings as SettingsIcon, Send } from "@/lib/icons";
import { CalendarCheck, CalendarDays, ClipboardCheck, History as HistoryIcon } from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Outlet, Routes, Route } from "react-router-dom";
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
  { label: "History", href: "/history", icon: HistoryIcon },
  { label: "Settings", href: "/settings", icon: SettingsIcon },
];

const managerNavItem = { label: "Approvals", href: "/approvals", icon: ClipboardCheck };

const AppFrame = () => {
  const user = useUser();
  const nav = user?.role === "manager" ? [...navItems.slice(0, 3), managerNavItem, ...navItems.slice(3)] : navItems;
  return (
    <AppShell
      layout="topbar"
      appName="LeaveSync"
      logo={<CalendarCheck className="size-5 text-primary" />}
      nav={nav}
      topBar={
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-muted-foreground sm:inline">{user?.name}</span>
          <Button variant="outline" size="sm" onClick={() => void signOut()}>
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
      }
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
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/history" element={<History />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
