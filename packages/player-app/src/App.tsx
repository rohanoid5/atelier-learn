import React, { useEffect, useState } from "react";
import { DesignSystemSwitcher } from "./components/DesignSystemSwitcher";
import { DesignSystemProvider } from "./design-system";
import { KitchenSinkPage } from "./pages/KitchenSinkPage";

function usePathname(): [string, (nextPath: string) => void] {
  const [pathname, setPathname] = useState(() =>
    typeof window !== "undefined" ? window.location.pathname : "/kitchen-sink",
  );

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = (nextPath: string) => {
    if (typeof window === "undefined") return;
    const search = window.location.search;
    window.history.replaceState(null, "", `${nextPath}${search}`);
    setPathname(nextPath);
  };

  return [pathname, navigate];
}

export function App() {
  const [pathname, navigate] = usePathname();

  useEffect(() => {
    if (pathname === "/" || pathname === "") {
      navigate("/kitchen-sink");
    }
  }, [pathname, navigate]);

  const isKitchenSink =
    pathname === "/kitchen-sink" || pathname === "/" || pathname === "";

  return (
    <DesignSystemProvider>
      <DesignSystemSwitcher />
      {isKitchenSink ? (
        <KitchenSinkPage />
      ) : (
        <main className="al-not-found">
          <div className="al-not-found__code">404 // ROUTE</div>
          <h1>Route not found: {pathname}</h1>
          <p>
            Open the live primitives showcase at{" "}
            <a
              href="/kitchen-sink"
              onClick={(e) => {
                e.preventDefault();
                navigate("/kitchen-sink");
              }}
            >
              /kitchen-sink
            </a>
            .
          </p>
        </main>
      )}
    </DesignSystemProvider>
  );
}
