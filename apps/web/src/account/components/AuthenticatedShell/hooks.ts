import { useEffect, useRef, useState } from "react";
import { requestGlobalLeave } from "../../../persistence";
import { readRoute } from "./utils";
import type { RouteState } from "./types";

function isSafeRelativePath(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//") && !/[\\\p{Cc}]/u.test(href);
}

export type NavigateFn = (
  href: string,
  options?: { readonly replace?: boolean },
) => Promise<boolean>;

export function useRoute(): [RouteState, NavigateFn] {
  const [route, setRoute] = useState<RouteState>(readRoute);
  const routeRef = useRef(route);
  useEffect(() => {
    routeRef.current = route;
  });

  useEffect(() => {
    const onPopState = () => {
      const targetRoute = readRoute();
      const current = routeRef.current;
      void requestGlobalLeave({
        reason: "popstate",
      }).then((allowed) => {
        if (allowed) {
          setRoute(targetRoute);
        } else {
          window.history.pushState(null, "", `${current.pathname}${current.search}`);
        }
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  function navigate(href: string, options?: { readonly replace?: boolean }): Promise<boolean> {
    if (!isSafeRelativePath(href)) {
      return Promise.resolve(false);
    }
    let target: URL;
    try {
      target = new URL(href, window.location.origin);
    } catch {
      return Promise.resolve(false);
    }
    if (target.protocol !== "https:" && target.protocol !== "http:") {
      return Promise.resolve(false);
    }
    return requestGlobalLeave({
      action: () => {
        if (target.origin !== window.location.origin) {
          if (target.protocol === "https:" || target.protocol === "http:") {
            window.location.assign(target.href);
          }
          return;
        }
        if (options?.replace) {
          window.history.replaceState(null, "", `${target.pathname}${target.search}${target.hash}`);
        } else {
          window.history.pushState(null, "", `${target.pathname}${target.search}${target.hash}`);
        }
        setRoute(readRoute());
        const reduceMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({ behavior: reduceMotion ? "auto" : "smooth", top: 0 });
      },
      reason: "navigate",
    });
  }

  return [route, navigate];
}
