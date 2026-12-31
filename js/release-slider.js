(() => {
  const slider = document.querySelector("[data-slider]");
  if (!slider) return;
  const controls = [...slider.querySelectorAll(".release-switch [aria-controls]")];
  const slides = controls.map(button => document.getElementById(button.getAttribute("aria-controls")));
  const rotation = slider.querySelector("[data-rotation]");
  let current = 0;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let timer;
  let start;

  function schedule() {
    clearTimeout(timer);
    if (paused || document.hidden || start) return;
    timer = setTimeout(() => {
      const rect = slider.getBoundingClientRect();
      if (rect.top < innerHeight && rect.bottom > 0 && !document.querySelector("dialog[open]")) {
        show(current + 1);
      }
      schedule();
    }, 8000);
  }

  function show(index) {
    current = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      slide.inert = i !== current;
      controls[i].setAttribute("aria-pressed", String(i === current));
    });
    slides[current].dispatchEvent(new Event("slidevisible"));
  }

  function setPaused(value) {
    paused = value;
    const key = paused ? "solitaireRelease.resume" : "solitaireRelease.pause";
    rotation.textContent = paused ? "▶" : "Ⅱ";
    rotation.dataset.i18nAttr = "aria-label:" + key;
    rotation.setAttribute("aria-label", window.ApriTouchI18n.t(key));
    schedule();
  }

  controls.forEach((button, i) => button.addEventListener("click", () => {
    setPaused(true);
    show(i);
  }));
  rotation.addEventListener("click", () => setPaused(!paused));
  // Don't rotate away from a partially filled form or a media viewer.
  for (const slide of slides) {
    slide.addEventListener("focusin", () => setPaused(true));
    slide.addEventListener("click", () => setPaused(true));
    slide.addEventListener("touchstart", event => {
      if (event.target.closest(".ws-gallery, input, button, a") || event.touches.length !== 1) return;
      start = event.touches[0];
      clearTimeout(timer);
    }, { passive: true });
    slide.addEventListener("touchend", event => {
      if (!start) return;
      const dx = event.changedTouches[0].clientX - start.clientX;
      const dy = event.changedTouches[0].clientY - start.clientY;
      start = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        setPaused(true);
        show(current + (dx < 0 ? 1 : -1));
      }
      schedule();
    });
    slide.addEventListener("touchcancel", () => { start = null; schedule(); });
  }
  document.addEventListener("visibilitychange", schedule);
  setPaused(paused);
})();
