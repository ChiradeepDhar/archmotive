import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import "./ui/app.css";
import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { AppProvider } from "./app/AppContext";
import { ContentProvider } from "./app/ContentContext";
import { AppLayout } from "./ui/Layout";
import { Loading } from "./ui/Loading";
import { Landing } from "./pages/Landing";
import { NotFound, RouteError } from "./pages/NotFound";
import { AuthCallback } from "./pages/AuthCallback";
import { GateBoundary } from "./ui/SignInDialog";
import { AuthorizationProvider } from "./authz/AuthorizationContext";
import { RequirePermission } from "./authz/guards";
import { installVisitorAnalytics } from "./analytics/tracker";

const Workspace = lazy(() => import("./pages/Workspace"));
const LabWorkspace = lazy(() => import("./pages/LabWorkspace"));
const KataWorkspace = lazy(() => import("./pages/KataWorkspace"));
const Dashboard = lazy(() => import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })));
const Practice = lazy(() => import("./pages/Practice").then((m) => ({ default: m.Practice })));
const Premium = lazy(() => import("./pages/Premium").then((m) => ({ default: m.Premium })));
const Privacy = lazy(() => import("./pages/Privacy").then((m) => ({ default: m.Privacy })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));
const Analytics = lazy(() => import("./pages/Analytics").then((m) => ({ default: m.Analytics })));
const AdminCustomers = lazy(() => import("./pages/AdminCustomers").then((m) => ({ default: m.AdminCustomers })));
const Academy = lazy(() => import("./system-design/Academy"));


const router = createBrowserRouter([
  { path: "/", element: <Landing />, errorElement: <RouteError /> },
  { path: "/auth/callback", element: <AuthCallback />, errorElement: <RouteError /> },
  { path: "/auth/google", element: <AuthCallback />, errorElement: <RouteError /> },
  {
    element: <Suspense fallback={<Loading />}><AppLayout /></Suspense>,
    errorElement: <RouteError />,
    children: [
      { path: "/app", element: <Dashboard /> },
      { path: "/practice", element: <Practice /> },
      { path: "/system-design/*", element: <Academy /> },
      { path: "/settings", element: <Settings /> },
      { path: "/premium", element: <Premium /> },
      { path: "/privacy", element: <Privacy /> },
      { path: "/analytics", element: <RequirePermission permission="analytics.read"><Analytics /></RequirePermission> },
      { path: "/admin/customers", element: <RequirePermission permission="customers.read"><AdminCustomers /></RequirePermission> },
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
  {
    path: "/lab/:labSlug",
    element: (
      <Suspense fallback={<Loading />}>
        <LabWorkspace />
      </Suspense>
    ),
    errorElement: <RouteError />,
  },
  {
    path: "/kata/:kataSlug",
    element: (
      <Suspense fallback={<Loading />}>
        <KataWorkspace />
      </Suspense>
    ),
    errorElement: <RouteError />,
  },
  { path: "*", element: <NotFound /> },
]);

installVisitorAnalytics(router);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <AuthorizationProvider>
        <ContentProvider>
          <GateBoundary>
            <RouterProvider router={router} />
          </GateBoundary>
        </ContentProvider>
      </AuthorizationProvider>
    </AppProvider>
  </StrictMode>,
);
