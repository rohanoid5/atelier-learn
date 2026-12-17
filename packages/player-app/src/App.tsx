import React, { useCallback, useEffect, useState } from "react";
import { DesignSystemSwitcher } from "./components/DesignSystemSwitcher";
import { DesignSystemProvider } from "./design-system";
import { HomePage } from "./pages/HomePage";
import { KitchenSinkPage } from "./pages/KitchenSinkPage";
import { CoursePlayerPage } from "./pages/course/CoursePlayerPage";
import { NewCoursePage } from "./pages/new/NewCoursePage";
import { PREVIEW_FRAME_PATH, PreviewFramePage } from "./pages/new/PreviewFramePage";

function normalizePath(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : "/";
}

function usePathname(): [string, (nextPath: string) => void] {
  const [pathname, setPathname] = useState(() =>
    typeof window !== "undefined" ? normalizePath(window.location.pathname) : "/",
  );

  useEffect(() => {
    const onPopState = () => setPathname(normalizePath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (typeof window === "undefined") return;
    if (nextPath.includes("?")) {
      const url = new URL(nextPath, window.location.origin);
      window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
      setPathname(normalizePath(url.pathname));
    } else if (nextPath.startsWith("/course/")) {
      const current = new URLSearchParams(window.location.search);
      const nextParams = new URLSearchParams();
      const modeParam = current.get("mode");
      if (modeParam) nextParams.set("mode", modeParam);
      const qs = nextParams.toString();
      window.history.pushState(null, "", qs ? `${nextPath}?${qs}` : nextPath);
      setPathname(normalizePath(nextPath));
    } else {
      const search = window.location.search;
      window.history.pushState(null, "", `${nextPath}${search}`);
      setPathname(normalizePath(nextPath));
    }
    window.scrollTo?.(0, 0);
  }, []);

  return [pathname, navigate];
}

export function App() {
  const [pathname, navigate] = usePathname();

  if (pathname === PREVIEW_FRAME_PATH) {
    // Embedded iframe: its studio comes only from ?design= and must not clobber the parent's saved choice.
    return (
      <DesignSystemProvider persist={false} hotkeys={false}>
        <PreviewFramePage />
      </DesignSystemProvider>
    );
  }

  const courseMatch = /^\/course\/([^/]+)$/.exec(pathname);

  let page: React.ReactNode;
  if (pathname === "/") {
    page = <HomePage navigate={navigate} />;
  } else if (pathname === "/new") {
    page = <NewCoursePage navigate={navigate} />;
  } else if (pathname === "/kitchen-sink") {
    page = <KitchenSinkPage />;
  } else if (courseMatch?.[1]) {
    page = (
      <CoursePlayerPage
        slug={decodeURIComponent(courseMatch[1])}
        navigate={navigate}
      />
    );
  } else {
    page = (
      <main className="al-not-found">
        <div className="al-not-found__code">404 // ROUTE</div>
        <h1>Route not found: {pathname}</h1>
        <p>
          Go to your{" "}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            courses
          </a>{" "}
          or start a{" "}
          <a
            href="/new"
            onClick={(e) => {
              e.preventDefault();
              navigate("/new");
            }}
          >
            new study studio
          </a>
          .
        </p>
      </main>
    );
  }

  return (
    <DesignSystemProvider>
      <DesignSystemSwitcher />
      {page}
    </DesignSystemProvider>
  );
}
