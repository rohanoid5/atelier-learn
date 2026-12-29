import { useCallback, useEffect, useState } from "react";
import { isStaticSiteMode } from "./runtime";

export interface AppLocation {
  pathname: string;
  search: string;
}

export function normalizePath(pathname: string): string {
  const withLeadingSlash = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return withLeadingSlash.length > 1
    ? withLeadingSlash.replace(/\/+$/, "")
    : "/";
}

export function isHashRoutingMode(): boolean {
  return isStaticSiteMode();
}

export function parseHashLocation(
  hash: string,
  fallbackSearch = "",
): AppLocation {
  const trimmed = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!trimmed) {
    return { pathname: "/", search: fallbackSearch };
  }
  const queryIdx = trimmed.indexOf("?");
  if (queryIdx === -1) {
    return {
      pathname: normalizePath(trimmed),
      search: fallbackSearch,
    };
  }
  const rawPath = trimmed.slice(0, queryIdx);
  const rawSearch = trimmed.slice(queryIdx);
  return {
    pathname: normalizePath(rawPath || "/"),
    search: rawSearch,
  };
}

export function getCurrentLocation(): AppLocation {
  if (typeof window === "undefined") {
    return { pathname: "/", search: "" };
  }
  if (isHashRoutingMode()) {
    return parseHashLocation(window.location.hash, window.location.search);
  }
  return {
    pathname: normalizePath(window.location.pathname),
    search: window.location.search,
  };
}

export function getCurrentSearchParams(): URLSearchParams {
  const { search } = getCurrentLocation();
  return new URLSearchParams(search);
}

export function formatRouteHref(path: string): string {
  const queryIdx = path.indexOf("?");
  const rawPath = queryIdx === -1 ? path : path.slice(0, queryIdx);
  const rawSearch = queryIdx === -1 ? "" : path.slice(queryIdx);
  const normalized = `${normalizePath(rawPath)}${rawSearch}`;
  return isHashRoutingMode() ? `#${normalized}` : normalized;
}

export function updateCurrentSearchParams(
  mutate: (params: URLSearchParams, pathname: string) => void,
): void {
  if (typeof window === "undefined") return;
  const current = getCurrentLocation();
  const params = new URLSearchParams(current.search);
  mutate(params, current.pathname);
  const qs = params.toString();

  if (isHashRoutingMode()) {
    const nextHash = `#${current.pathname}${qs ? `?${qs}` : ""}`;
    const base = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, "", `${base}${nextHash}`);
    return;
  }

  const url = new URL(window.location.href);
  url.search = qs ? `?${qs}` : "";
  window.history.replaceState(
    null,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}

function buildNextLocation(nextPath: string, current: AppLocation): AppLocation {
  if (nextPath.includes("?")) {
    const url = new URL(nextPath, "http://atelier.local");
    return {
      pathname: normalizePath(url.pathname),
      search: url.search,
    };
  }
  const normalized = normalizePath(nextPath);
  if (normalized.startsWith("/course/") || normalized === "/new") {
    const currentParams = new URLSearchParams(current.search);
    const nextParams = new URLSearchParams();
    const modeParam = currentParams.get("mode");
    if (modeParam) nextParams.set("mode", modeParam);
    const qs = nextParams.toString();
    return {
      pathname: normalized,
      search: qs ? `?${qs}` : "",
    };
  }
  return {
    pathname: normalized,
    search: current.search,
  };
}

export interface AppRouterState {
  pathname: string;
  search: string;
  hashMode: boolean;
  navigate: (nextPath: string) => void;
  href: (path: string) => string;
}

export function useAppRouter(): AppRouterState {
  const hashMode = isHashRoutingMode();
  const [loc, setLoc] = useState<AppLocation>(() => getCurrentLocation());

  useEffect(() => {
    const sync = () => setLoc(getCurrentLocation());
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  const navigate = useCallback(
    (nextPath: string) => {
      if (typeof window === "undefined") return;
      const current = getCurrentLocation();
      const target = buildNextLocation(nextPath, current);

      if (isHashRoutingMode()) {
        const nextHash = `#${target.pathname}${target.search}`;
        if (window.location.hash !== nextHash) {
          window.location.hash = nextHash;
        }
        setLoc(target);
      } else {
        const fullUrl = `${target.pathname}${target.search}`;
        window.history.pushState(null, "", fullUrl);
        setLoc(target);
      }

      window.scrollTo?.(0, 0);
    },
    [],
  );

  return {
    pathname: loc.pathname,
    search: loc.search,
    hashMode,
    navigate,
    href: formatRouteHref,
  };
}
