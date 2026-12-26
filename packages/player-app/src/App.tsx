import React, { Suspense } from "react";
import { BackgroundCompilePill } from "./components/BackgroundCompilePill";
import { DesignSystemSwitcher } from "./components/DesignSystemSwitcher";
import { DesignSystemProvider } from "./design-system";
import { useFlag } from "./flags";
import { TourOverlay } from "./onboarding/TourOverlay";
import { CreditsPage } from "./pages/CreditsPage";
import { HomePage } from "./pages/HomePage";
import { KitchenSinkPage } from "./pages/KitchenSinkPage";
import { CoursePlayerPage } from "./pages/course/CoursePlayerPage";
import { NewCoursePage } from "./pages/new/NewCoursePage";
import { PREVIEW_FRAME_PATH, PreviewFramePage } from "./pages/new/PreviewFramePage";
import { WelcomePage } from "./pages/welcome/WelcomePage";
import { McpSettingsPage } from "./pages/settings/McpSettingsPage";
import {
  formatRouteHref,
  isAuthoringEnabled,
  useAppRouter,
} from "./platform";
import { DEBUG_TOOLS, isDebugPageEnabled } from "./platform/bootstrap";

const DebugPage = DEBUG_TOOLS
  ? React.lazy(() => import("./pages/debug/DebugPage"))
  : null;

export function App() {
  const { pathname, navigate } = useAppRouter();
  const authoringEnabled = isAuthoringEnabled();
  const onboardingEnabled = useFlag("onboarding") === "on";

  if (authoringEnabled && pathname === PREVIEW_FRAME_PATH) {
    // Embedded iframe: its studio comes only from ?design= and must not clobber the parent's saved choice.
    return (
      <DesignSystemProvider persist={false} hotkeys={false}>
        <PreviewFramePage />
      </DesignSystemProvider>
    );
  }

  const courseMatch = /^\/course\/([^/]+)$/.exec(pathname);
  const isMcpSettingsRoute =
    pathname === "/settings" ||
    pathname === "/settings/mcp" ||
    pathname === "/settings/ai-provider";

  let page: React.ReactNode;
  if (pathname === "/") {
    page = <HomePage navigate={navigate} />;
  } else if (authoringEnabled && pathname === "/new") {
    page = <NewCoursePage navigate={navigate} />;
  } else if (authoringEnabled && isMcpSettingsRoute) {
    page = (
      <McpSettingsPage
        navigate={navigate}
        initialOpenProviderDrawer={pathname === "/settings/ai-provider"}
      />
    );
  } else if (authoringEnabled && onboardingEnabled && pathname === "/welcome") {
    page = <WelcomePage navigate={navigate} />;
  } else if (DebugPage && isDebugPageEnabled() && pathname === "/debug") {
    page = (
      <Suspense fallback={null}>
        <DebugPage navigate={navigate} />
      </Suspense>
    );
  } else if (pathname === "/credits") {
    page = <CreditsPage />;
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
    const blockedAuthoringRoute =
      !authoringEnabled &&
      (pathname === "/new" ||
        pathname === PREVIEW_FRAME_PATH ||
        isMcpSettingsRoute);
    page = (
      <main className="al-not-found">
        <div className="al-not-found__code">
          {blockedAuthoringRoute ? "PLAYER // READ-ONLY" : "404 // ROUTE"}
        </div>
        <h1>
          {blockedAuthoringRoute
            ? "Authoring & Settings are disabled in Static Player mode"
            : `Route not found: ${pathname}`}
        </h1>
        <p>
          Go to your{" "}
          <a
            href={formatRouteHref("/")}
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            courses
          </a>
          {authoringEnabled ? (
            <>
              {" "}
              or start a{" "}
              <a
                href={formatRouteHref("/new")}
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/new");
                }}
              >
                new study studio
              </a>
            </>
          ) : null}
          .
        </p>
      </main>
    );
  }

  const isWorkshopRoute = Boolean(courseMatch?.[1]) || pathname === "/kitchen-sink";

  return (
    <DesignSystemProvider modeHotkeys={isWorkshopRoute}>
      <DesignSystemSwitcher
        showModeControls={isWorkshopRoute}
        pathname={pathname}
        navigate={navigate}
        authoringEnabled={authoringEnabled}
      />
      {page}
      {authoringEnabled ? (
        <>
          <BackgroundCompilePill pathname={pathname} navigate={navigate} />
          <TourOverlay pathname={pathname} navigate={navigate} />
        </>
      ) : null}
    </DesignSystemProvider>
  );
}
