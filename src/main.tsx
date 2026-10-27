import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AppProvider } from "./app/AppContext";
import { ContentProvider } from "./app/ContentContext";
import { AppLayout } from "./ui/Layout";
import { Landing } from "./pages/Landing";
import { NotFound, RouteError } from "./pages/NotFound";
import { AuthCallback } from "./pages/AuthCallback";
import { GateBoundary } from "./ui/SignInDialog";

const Workspace = lazy(() => import("./pages/Workspace"));
const Dashboard = lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })));
const Practice = lazy(() => import("./pages/Practice").then((m) => ({ default: m.Practice })));
const Premium = lazy(() => import("./pages/Premium").then((m) => ({ default: m.Premium })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));

function Loading() {
  return <div className="p-8 text-sm text-muted" role="status">Loading…</div>;
}

const router = createBrowserRouter([
  { path: "/", element: <Landing />, errorElement: <RouteError /> },
  { path: "/auth/callback", element: <AuthCallback />, errorElement: <RouteError /> },
  {
    element: <Suspense fallback={<Loading />}><AppLayout /></Suspense>,
    errorElement: <RouteError />,
    children: [
      { path: "/app", element: <Dashboard /> },
      { path: "/practice", element: <Practice /> },
      { path: "/settings", element: <Settings /> },
      { path: "/premium", element: <Premium /> },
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
      <ContentProvider>
        <GateBoundary>
          <RouterProvider router={router} />
        </GateBoundary>
      </ContentProvider>
    </AppProvider>
  </StrictMode>,
);
