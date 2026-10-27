import { Link, NavLink, Outlet } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { AccountButton, MigrationBanner } from "./Account";
import { cx, Logo } from "./kit";

export function ThemeToggle() {
  const { prefs, setPrefs } = useApp();
  const dark = document.documentElement.dataset.theme === "dark";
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
  cx("rounded-md px-2.5 py-1.5 text-sm", isActive ? "bg-panel-2 text-ink" : "text-muted hover:text-ink");

export function TopBar({ children }: { children?: React.ReactNode }) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel px-4">
      <Link to="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="AfterMerge home">
        <Logo />
        <span className="hidden sm:inline">AfterMerge</span>
      </Link>
      <nav aria-label="Main" className="flex items-center gap-1">
        <NavLink to="/app" className={navClass}>
          Dashboard
        </NavLink>
        <NavLink to="/practice" className={navClass}>
          Practice
        </NavLink>
        <NavLink to="/premium" className={navClass}>
          Premium
        </NavLink>
        <NavLink to="/settings" className={navClass}>
          Settings
        </NavLink>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        {children}
        <ThemeToggle />
        <AccountButton />
      </div>
    </header>
  );
}

export function StorageNotice() {
  const { persistent } = useApp();
  if (persistent !== false) return null;
  return (
    <div role="alert" className="border-b border-warn/40 bg-warn-soft px-4 py-2 text-xs text-warn">
      This browser is not letting AfterMerge store data. Your work lasts until you close this tab. Use Settings → Export to keep a copy.
    </div>
  );
}

export function AppLayout() {
  return (
    <div className="flex min-h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <TopBar />
      <StorageNotice />
      <MigrationBanner />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

function Footer() {
  const { account } = useApp();
  return (
    <footer className="border-t border-line px-4 py-4 text-xs text-muted">
      AfterMerge free pilot. Code runs in your browser in a simulated environment;{" "}
      {account ? "your code and progress sync to your account." : "progress is stored on this device until you sign in."}
    </footer>
  );
}
