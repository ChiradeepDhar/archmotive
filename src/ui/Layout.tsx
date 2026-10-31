import { Link, NavLink, Outlet } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { AccountButton, MigrationBanner } from "./Account";
import { cx, Logo } from "./kit";
import { useDarkTheme } from "./useDarkTheme";
import { Can } from "@/authz/guards";

export function ThemeToggle() {
  const { prefs, setPrefs } = useApp();
  const dark = useDarkTheme();
  return (
    <button
      onClick={() => setPrefs({ theme: dark ? "light" : "dark" })}
      className="rounded-md px-2 py-1 text-xs text-muted hover:bg-panel-2 hover:text-ink"
      aria-label={`Switch to ${dark ? "light" : "dark"} theme`}
      title={prefs.theme === "system" ? "Following your system theme" : undefined}
    >
      {dark ? "Light" : "Dark"}
    </button>
  );
}

const navClass = ({ isActive }: { isActive: boolean }) =>
  cx("am-app-nav-link", isActive && "is-active");

export function TopBar({ children }: { children?: React.ReactNode }) {
  return (
    <header className="am-app-header">
      <div className="am-app-top">
      <Link to="/" className="am-app-brand" aria-label="Archmotive home">
        <Logo />
        <span>Archmotive<span className="am-brand-dot">.</span></span>
      </Link>
      <nav aria-label="Main" className="am-app-nav">
        <NavLink to="/app" className={navClass}>
          Dashboard
        </NavLink>
        <NavLink to="/practice" className={navClass}>
          Practice
        </NavLink>
        <NavLink to="/system-design" className={navClass}>
          System Design
        </NavLink>
        <NavLink to="/premium" className={navClass}>
          Premium
        </NavLink>
        <NavLink to="/settings" className={navClass}>
          Settings
        </NavLink>
        <Can permission="analytics.read"><NavLink to="/analytics" className={navClass}>Analytics</NavLink></Can>
        <Can permission="customers.read"><NavLink to="/admin/customers" className={navClass}>Customers</NavLink></Can>
      </nav>
      <div className="am-app-header-tools">
        {children}
        <div className="am-app-theme"><ThemeToggle /></div>
        <div className="am-app-header-account"><AccountButton /></div>
      </div>
      </div>
    </header>
  );
}

export function StorageNotice() {
  const { persistent } = useApp();
  if (persistent !== false) return null;
  return (
    <div role="alert" className="border-b border-warn/40 bg-warn-soft px-4 py-2 text-xs text-warn">
      This browser is not letting Archmotive store data. Your work lasts until you close this tab. Use Settings → Export to keep a copy.
    </div>
  );
}

export function AppLayout() {
  return (
    <div className="am-app-shell flex min-h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <TopBar />
      <StorageNotice />
      <MigrationBanner />
      <main id="main" className="am-app-main flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

function Footer() {
  const { account } = useApp();
  return (
    <footer className="am-app-footer">
      <span><strong>Archmotive.</strong> A practice ground for engineering judgment.</span>
      <span>{account?.expired ? "Your saved work stays on this device while you reconnect." : account ? "Your code and progress sync to your account." : "Your progress stays on this device until you sign in."}</span>
      <Link className="am-inline-link" to="/settings#visitor-privacy">Visitor privacy</Link>
    </footer>
  );
}
