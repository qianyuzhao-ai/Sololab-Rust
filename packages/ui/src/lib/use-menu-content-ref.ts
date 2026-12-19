import { useComposedRefs } from "@radix-ui/react-compose-refs";
import type { Ref } from "react";

// Follow Radix's own modal boundary. Its marker is reference counted across
// portals and excludes live regions. Non-modal menus do not set it.
const marker = "data-aria-hidden";

function observeBackground(body: HTMLElement) {
  const owned = new Set<Element>();

  function sync(element: Element) {
    if (element.getAttribute(marker) === "true" && element.getAttribute("aria-hidden") === "true") {
      if (!element.hasAttribute("inert")) {
        element.setAttribute("inert", "");
        owned.add(element);
      }
    } else if (owned.delete(element)) {
      element.removeAttribute("inert");
    }
  }

  const observer = new MutationObserver((records) => {
    for (const { target } of records) sync(target as Element);
  });
  observer.observe(body, { subtree: true, attributeFilter: [marker] });
  body.querySelectorAll(`[${marker}]`).forEach(sync);

  return () => {
    observer.disconnect();
    for (const element of owned) element.removeAttribute("inert");
  };
}

const scopes = new WeakMap<HTMLElement, { users: number; release: () => void }>();

function attach(content: HTMLElement | null) {
  if (!content) return;
  const { body } = content.ownerDocument;
  let scope = scopes.get(body);
  if (!scope) {
    scope = { users: 0, release: observeBackground(body) };
    scopes.set(body, scope);
  }
  scope.users++;
  return () => {
    if (--scope.users === 0) {
      scope.release();
      scopes.delete(body);
    }
  };
}

// Content can stay mounted through its exit animation. Release on portal
// detachment, before Radix restores focus to the trigger.
export function useMenuContentRef<T extends HTMLElement>(ref: Ref<T> | undefined) {
  return useComposedRefs<T>(ref, attach);
}
