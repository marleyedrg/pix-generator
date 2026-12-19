(() => {
  const INTERACTIVE_SELECTOR = [
    ".btn",
    ".icon-btn",
    ".recent-amounts__btn",
    ".pix-opcional__resumo",
    ".link-voltar",
    ".gps__link",
    ".switch-row"
  ].join(", ");

  const PRESS_CLASS = "tap-pressed";
  const RIPPLE_CLASS = "tap-ripple";
  const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia(REDUCED_MOTION_QUERY).matches
    );
  }

  function isDisabled(el) {
    return (
      el.matches(":disabled") ||
      el.getAttribute("aria-disabled") === "true" ||
      Boolean(el.closest('[aria-disabled="true"]'))
    );
  }

  function triggerPress(el) {
    el.classList.remove(PRESS_CLASS);
    void el.offsetWidth;
    el.classList.add(PRESS_CLASS);
  }

  function spawnRipple(el, clientX, clientY) {
    const rect = el.getBoundingClientRect();
    const dx = Math.max(clientX - rect.left, rect.right - clientX);
    const dy = Math.max(clientY - rect.top, rect.bottom - clientY);
    const size = Math.hypot(dx, dy) * 2;

    const ripple = document.createElement("span");
    ripple.className = RIPPLE_CLASS;
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${clientX - rect.left - size / 2}px`;
    ripple.style.top = `${clientY - rect.top - size / 2}px`;
    el.appendChild(ripple);

    let fallbackId = 0;
    const cleanup = () => {
      window.clearTimeout(fallbackId);
      ripple.remove();
    };
    ripple.addEventListener("animationend", cleanup, { once: true });
    fallbackId = window.setTimeout(cleanup, 700);
  }

  document.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0) return;
      if (prefersReducedMotion()) return;

      const origin = event.target;
      if (!(origin instanceof Element)) return;

      const target = origin.closest(INTERACTIVE_SELECTOR);
      if (!target || isDisabled(target)) return;

      triggerPress(target);
      spawnRipple(target, event.clientX, event.clientY);
    },
    { passive: true }
  );
})();
