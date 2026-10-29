import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { useAcademy } from "./state";
import { useAcademyContent } from "./ContentProvider";
const Hub = lazy(() => import("./pages/Hub"));
const LessonPage = lazy(() => import("./pages/LessonPage"));
const ProblemPage = lazy(() => import("./pages/ProblemPage"));
const PracticeStudio = lazy(() => import("./pages/PracticeStudio"));
export default function AcademyShell() {
  const { pathname, search } = useLocation(),
    { error } = useAcademy();
  const { catalog, status, error: contentError, retry } = useAcademyContent();
  const [open, setOpen] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const header = document.querySelector(".am-app-header");
    if (!header) return;
    const measure = () =>
      shell.current?.style.setProperty(
        "--sd-header-height",
        `${header.getBoundingClientRect().height}px`,
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);
  const overview = pathname.replace(/\/$/, "") === "/system-design";
  const area = overview
    ? (new URLSearchParams(search).get("area") ?? "overview")
    : "";
  useEffect(() => {
    document.title = "System Design Academy · Archmotive";
  }, []);
  useEffect(() => {
    setOpen(false);
  }, [pathname, search]);
  return (
    <div ref={shell} className="sd-academy sd-with-rail">
      <button
        className="sd-rail-toggle"
        aria-expanded={open}
        aria-controls="sd-academy-rail"
        onClick={() => setOpen((v) => !v)}
      >
        ◈ Academy navigation <span>{open ? "−" : "+"}</span>
      </button>
      <aside
        id="sd-academy-rail"
        className={`sd-rail ${open ? "is-open" : ""}`}
        aria-label="System Design academy navigation"
      >
        <Link to="/system-design" className="sd-wordmark">
          <span aria-hidden="true">◈</span>
          <span>
            System Design<small>THE ARCHITECTURE ACADEMY</small>
          </span>
        </Link>
        <span className="sd-rail-caption">YOUR LEARNING SPACE</span>
        <nav aria-label="System Design sections">
          {[
            ["Overview", "◈", "/system-design", area === "overview"],
            [
              "Learn fundamentals",
              "⌁",
              "/system-design?area=learn",
              pathname.includes("/learn/") || area === "learn",
            ],
            [
              "HLD systems",
              "⑂",
              "/system-design?area=hld",
              pathname.includes("/hld/") || area === "hld",
            ],
            [
              "LLD systems",
              "{ }",
              "/system-design?area=lld",
              pathname.includes("/lld/") || area === "lld",
            ],
            [
              "Playground",
              "⊞",
              "/system-design/playground",
              pathname.endsWith("/playground"),
            ],
            [
              "Interview studio",
              "◷",
              "/system-design/interview",
              pathname.includes("/interview"),
            ],
          ].map(([label, icon, url, active]) => (
            <Link
              key={String(label)}
              to={String(url)}
              aria-current={active ? "page" : undefined}
              className={active ? "is-active" : ""}
            >
              <span aria-hidden="true">{icon}</span>
              {label}
              <i aria-hidden="true">↗</i>
            </Link>
          ))}
        </nav>
        <div className="sd-rail-bottom">
          <span className="sd-section-label">LEARN → REASON → DESIGN</span>
          <p>A strong design starts with a clear explanation.</p>
          {catalog && (
            <small>
              {catalog.lessons.length} published lessons ·{" "}
              {catalog.lessons.reduce((n, l) => n + l.questionCount, 0)}{" "}
              interview questions
            </small>
          )}
        </div>
      </aside>
      <div className="sd-main-content">
        {error && (
          <p className="sd-save-error" role="alert">
            {error}
          </p>
        )}
        {status === "offline" && (
          <p className="sd-content-notice" role="status">
            Showing the course library saved on this device. Previously opened
            lessons remain available offline.{" "}
            <button onClick={retry}>Reconnect</button>
          </p>
        )}
        {!catalog ? (
          status === "error" ? (
            <div className="sd-empty" role="alert">
              <h1>The course library could not be opened.</h1>
              <p>{contentError}</p>
              <button className="sd-button" onClick={retry}>
                Try again
              </button>
            </div>
          ) : (
            <div className="sd-loading" role="status">
              Loading the course library…
            </div>
          )
        ) : (
          <Suspense
            fallback={
              <div className="sd-loading" role="status">
                Opening your architecture studio…
              </div>
            }
          >
            <Routes>
              <Route index element={<Hub />} />
              <Route path="problems/:id" element={<ProblemPage />} />
              <Route path="learn/:slug" element={<LessonPage />} />
              <Route path="hld/:slug" element={<LessonPage />} />
              <Route path="lld/:slug" element={<LessonPage />} />
              <Route path="playground" element={<PracticeStudio />} />
              <Route path="interview" element={<PracticeStudio interview />} />
              <Route
                path="*"
                element={
                  <div className="sd-empty">
                    <h1>That studio could not be found.</h1>
                    <Link to="/system-design">Return to the academy →</Link>
                  </div>
                }
              />
            </Routes>
          </Suspense>
        )}
      </div>
    </div>
  );
}
