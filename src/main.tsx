import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AppProvider } from "./app/AppContext";
import { AppLayout } from "./ui/Layout";
import { Landing } from "./pages/Landing";
import { Dashboard } from "./pages/Dashboard";
import { Practice } from "./pages/Practice";
import { Settings } from "./pages/Settings";
import { NotFound, RouteError } from "./pages/NotFound";
import { AuthCallback } from "./pages/AuthCallback";

const Workspace = lazy(() => import("./pages/Workspace"));

function Loading() {
  return <div className="p-8 text-sm text-muted">Loading workspace…</div>;
}

const router = createBrowserRouter([
  { path: "/", element: <Landing />, errorElement: <RouteError /> },
  { path: "/auth/callback", element: <AuthCallback />, errorElement: <RouteError /> },
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { path: "/app", element: <Dashboard /> },
      { path: "/practice", element: <Practice /> },
      { path: "/settings", element: <Settings /> },
    ],
  },
  {
    path: "/m/:missionId",
    element: (
      <Suspense fallback={<Loading />}>
        <Workspace />
      </Suspense>
    ),
    errorElement: <RouteError />,
  },
  { path: "*", element: <NotFound /> },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <RouterProvider router={router} />
    </AppProvider>
  </StrictMode>,
);
