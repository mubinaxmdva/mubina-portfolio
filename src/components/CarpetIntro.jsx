import { useLayoutEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import "./CarpetIntro.css";

const INTRO_KEY = "mivora-film-intro-v2";

function shouldPlayIntro() {
  if (typeof window === "undefined") return false;

  try {
    return (
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      !window.sessionStorage.getItem(INTRO_KEY)
    );
  } catch {
    return false;
  }
}

function CarpetIntro() {
  const [isVisible, setIsVisible] = useState(shouldPlayIntro);
  const introRef = useRef(null);

  useLayoutEffect(() => {
    if (!isVisible || !introRef.current) return undefined;

    const overlay = introRef.current;
    const root = document.getElementById("root");
    const html = document.documentElement;
    const body = document.body;
    const previousHtmlOverflow = html.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const previousScrollY = window.scrollY;
    const rootChildren = root ? Array.from(root.children) : [];
    const previousVisibility = rootChildren.map(
      (child) => child.style.visibility,
    );
    let runtime;
    let timeline;
    let disposed = false;
    let resizeHandler;

    const restorePage = () => {
      rootChildren.forEach((child, index) => {
        child.style.visibility = previousVisibility[index];
      });
      html.style.overflow = previousHtmlOverflow;
      body.style.overflow = previousBodyOverflow;
      window.scrollTo(0, previousScrollY);
    };

    const finishIntro = () => {
      if (disposed) return;
      try {
        window.sessionStorage.setItem(INTRO_KEY, "played");
      } catch {
        // The animation is still complete when session storage is unavailable.
      }
      setIsVisible(false);
    };

    const initializeFilm = async () => {
      try {
        const startupStartedAt = performance.now();
        window.sessionStorage.setItem(INTRO_KEY, "running");
        html.style.overflow = "hidden";
        body.style.overflow = "hidden";

        const moduleImportStartedAt = performance.now();
        const { createFilmRuntime } = await import("./portfolioFilmRuntime.js");
        const moduleImportMs = performance.now() - moduleImportStartedAt;
        runtime = await createFilmRuntime(overlay, {
          startupStartedAt,
          moduleImportMs,
        });

        if (disposed) {
          runtime.dispose();
          return;
        }

        overlay.dataset.ready = "true";
        rootChildren.forEach((child) => {
          if (child !== overlay) child.style.visibility = "hidden";
        });
        overlay.style.backgroundColor = "transparent";

        resizeHandler = () => finishIntro();
        window.addEventListener("resize", resizeHandler, { once: true });

        const travel = { distance: 0 };
        timeline = gsap.to(travel, {
          distance: runtime.totalDistance,
          duration: 3.65,
          ease: "power1.inOut",
          onUpdate: () => runtime?.drawFrame(travel.distance),
          onComplete: finishIntro,
        });
      } catch (error) {
        if (import.meta.env.DEV) {
          console.error("[film-intro] initialization failed", error);
        }
        restorePage();
        finishIntro();
      }
    };

    initializeFilm();

    return () => {
      disposed = true;
      timeline?.kill();
      if (resizeHandler) window.removeEventListener("resize", resizeHandler);
      restorePage();
      runtime?.dispose();
    };
  }, [isVisible]);

  if (!isVisible) return null;

  return (
      <div ref={introRef} className="film-intro-overlay" aria-hidden="true">
        <div className="film-loading-indicator">
          <span className="film-loading-mark" />
          <span>Preparing the reveal</span>
        </div>
      </div>
  );
}

export default CarpetIntro;
