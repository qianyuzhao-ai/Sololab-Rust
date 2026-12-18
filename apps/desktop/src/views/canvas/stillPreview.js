// Runs only inside a script-enabled, opaque-origin overview iframe. Allow
// first-paint work but never start a recurring loop.
(() => {
  const raf = window.requestAnimationFrame.bind(window);
  const later = window.setTimeout.bind(window);
  let frozen = false;
  let drawing = false;
  window.requestAnimationFrame = (draw) => {
    if (frozen || drawing) return 0;
    return raf((time) => {
      if (frozen) return;
      drawing = true;
      try { draw(time); } finally { drawing = false; }
    });
  };
  window.setInterval = () => 0;
  window.setTimeout = (fn, delay, ...args) => {
    if (frozen || delay > 16 || typeof fn !== "function") return 0;
    return later(() => { if (!frozen) fn(...args); }, delay);
  };
  const animate = Element.prototype.animate;
  if (animate) {
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      animation.pause();
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
      return animation;
    };
  }
  document.addEventListener("play", (event) => event.target.pause?.(), true);

  function freeze() {
    if (frozen || !document.body) return;
    frozen = true;
    document.querySelectorAll("video,audio").forEach((node) => node.pause());
    document.querySelectorAll("svg").forEach((node) => node.pauseAnimations?.());
    // Keep the paused first paint for surfaces that cannot survive DOM cloning.
    if (document.querySelector("canvas,video,iframe,object,embed") ||
        Array.from(document.querySelectorAll("*")).some((node) => node.shadowRoot)) return;
    // Avoid losing CSS-in-JS rules and SVG pause state on a second parse.
    if (document.querySelector("animate,animateTransform,animateMotion,set") ||
        Array.from(document.querySelectorAll("style")).some((node) =>
          !node.textContent.trim() && node.sheet?.cssRules.length)) return;
    const clone = document.documentElement.cloneNode(true);
    clone.querySelectorAll("script,meta,base,link,template").forEach((node) => node.remove());
    clone.querySelectorAll("input").forEach((node) => node.removeAttribute("value"));
    clone.querySelectorAll("textarea").forEach((node) => node.textContent = "");
    const html = clone.outerHTML;
    if (html.length <= 524288) parent.postMessage({ type: "sololab-snapshot", html }, "*");
  }
  addEventListener("load", () => {
    raf(() => raf(freeze));
    // Hidden webviews may throttle animation frames.
    later(freeze, 250);
  }, { once: true });
})();
