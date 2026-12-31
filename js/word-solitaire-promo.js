(function () {
  "use strict";

  const signupIdentities = new Map();
  const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  function createGuid() {
    if (window.crypto.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  async function signupIdentity(email, gameId, storagePrefix) {
    // The API identifies registrations by device, not username. Reuse an ID
    // only for the same address; otherwise an old device can falsely confirm
    // a different address. Persist a digest and random IDs, never the email.
    const normalized = email.trim().toLowerCase();
    const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const key = `${storagePrefix}.signup.v1.${gameId}.${hash}`;
    if (signupIdentities.has(key)) return signupIdentities.get(key);
    let identity;
    try {
      const saved = JSON.parse(window.localStorage.getItem(key));
      if (guidPattern.test(saved?.deviceId) && guidPattern.test(saved?.playerId)) identity = saved;
    } catch (_) { /* A retry in this page still reuses its in-memory identity. */ }
    if (!identity) identity = { deviceId: createGuid(), playerId: createGuid() };
    signupIdentities.set(key, identity);
    try { window.localStorage.setItem(key, JSON.stringify(identity)); } catch (_) { /* Storage can be unavailable in private browsing. */ }
    return identity;
  }

  async function submitReleaseNotification({ email, consent, isOneWord, storagePrefix }) {
    const config = window.ApriTouchConfig?.[isOneWord ? "onewordSignup" : "wordSolitaireSignup"];
    if (!consent || !email || !config?.url || !config?.gameId) throw new Error("Signup unavailable");
    const identity = await signupIdentity(email, config.gameId, storagePrefix);
    const endpoint = new URL(config.url);
    endpoint.searchParams.set("hintsCount", "0");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await window.fetch(endpoint.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json", Game: config.gameId },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        body: JSON.stringify({
          playerId: identity.playerId,
          gameId: config.gameId,
          deviceUniqueIdentifier: identity.deviceId,
          username: email.trim(),
          birthDayRange: "18-65"
        })
      });
      if (!response.ok) throw new Error("Signup request failed");
      const result = await response.json();
      if (result?.success !== true) throw new Error("Signup not confirmed");
      return { success: true, newRegistration: result.gameExist === false };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function setupPromo() {
    const banner = document.getElementById("word-solitaire-promo");
    if (!banner) return;
    function preserveCampaignLinks(links) {
      const currentUrl = new URL(window.location.href);
      const campaignKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id"];
      const presentKeys = campaignKeys.filter((key) => currentUrl.searchParams.has(key));
      if (!presentKeys.length) return;
      const siteRoot = new URL(document.body.dataset.base || "./", currentUrl);
      const allowedPaths = new Set([
        siteRoot.pathname,
        new URL("index.html", siteRoot).pathname,
        new URL("games/word-solitaire.html", siteRoot).pathname,
        new URL("games/oneword.html", siteRoot).pathname
      ]);
      (links || document.querySelectorAll("a[href]")).forEach((link) => {
        let destination;
        try { destination = new URL(link.getAttribute("href"), currentUrl); } catch (_) { return; }
        if (destination.origin !== currentUrl.origin || !allowedPaths.has(destination.pathname)) return;
        let changed = false;
        presentKeys.forEach((key) => {
          if (destination.searchParams.has(key)) return;
          destination.searchParams.set(key, currentUrl.searchParams.get(key));
          changed = true;
        });
        if (changed) link.setAttribute("href", `${destination.pathname}${destination.search}${destination.hash}`);
      });
    }
    function preserveCampaignAfterRender() {
      preserveCampaignLinks();
      // Deferred scripts can initialize before app.js renders at DOMContentLoaded.
      // The microtask also runs after every synchronous language-change handler.
      Promise.resolve().then(() => preserveCampaignLinks());
    }
    preserveCampaignAfterRender();
    document.addEventListener("DOMContentLoaded", preserveCampaignAfterRender, { once: true });
    window.addEventListener("apritouch:languagechange", preserveCampaignAfterRender);
    function preserveActivatedLink(event) {
      const link = event.target?.closest?.("a[href]");
      if (link) preserveCampaignLinks([link]);
    }
    // Cover later inserted cards, keyboard activation and opening a new tab.
    ["click", "auxclick", "contextmenu"].forEach((name) => document.addEventListener(name, preserveActivatedLink, true));


    setupGame(banner, document.body.dataset.page === "oneword");
    const second = document.getElementById("oneword-promo");
    if (second) setupGame(second, true);
  }

  function setupGame(banner, isOneWord) {
    const gameName = isOneWord ? "oneword" : "word_solitaire";
    const storagePrefix = isOneWord ? "apritouch.oneword" : "apritouch.wordSolitaire";
    const storageKey = `${storagePrefix}.vote.v1`;
    const legacyStorageKey = `${storagePrefix}.interested.v1`;
    const surface = banner.dataset.wsSurface === "game_page" ? "game_page" : "homepage";
    const interest = banner.querySelector("[data-ws-interest]");
    const interestLabel = banner.querySelector("[data-ws-interest-label]");
    const notInterested = banner.querySelector("[data-ws-not-interested]");
    const notInterestedLabel = banner.querySelector("[data-ws-not-interested-label]");
    const confirmation = banner.querySelector("[data-ws-confirmation]");

    function validVote(value) {
      return value === "interest" || value === "not_interested";
    }
    function storedVote() {
      try {
        const value = window.localStorage.getItem(storageKey);
        if (validVote(value)) return value;
        if (window.localStorage.getItem(legacyStorageKey) === "1") {
          try { window.localStorage.setItem(storageKey, "interest"); } catch (_) { /* Reading the previous vote still locks the buttons. */ }
          return "interest";
        }
      } catch (_) {
        // A session-local vote still works when storage is unavailable.
      }
      return null;
    }

    let vote = storedVote();

    // Existing GA reads campaign attribution from the current page URL.
    // Only fixed metadata is added; no arbitrary query parameters are copied.
    // Email values and consent state never enter analytics or browser storage.
    function track(name) {
      if (typeof window.gtag !== "function") return;
      try {
        const metadata = {
          game_name: gameName,
          language: window.ApriTouchI18n?.getLanguage() || "en",
          surface
        };
        window.gtag("event", name.replace(/^word_solitaire/, gameName), metadata);
      } catch (_) {
        // Analytics availability must not prevent interaction with the banner.
      }
    }

    function setTranslatedLabel(label, key) {
      if (!label) return;
      label.dataset.i18n = key;
      if (window.ApriTouchI18n) label.textContent = window.ApriTouchI18n.t(key);
    }
    function renderVote() {
      if (interest) {
        interest.disabled = Boolean(vote);
        interest.setAttribute("aria-pressed", String(vote === "interest"));
      }
      if (notInterested) {
        notInterested.disabled = Boolean(vote);
        notInterested.setAttribute("aria-pressed", String(vote === "not_interested"));
      }
      if (confirmation) confirmation.hidden = !vote;
      const positiveKey = vote === "interest" ? "wordSolitaire.interested" : vote === "not_interested" ? "wordSolitaire.voteRecorded" : "wordSolitaire.interest";
      setTranslatedLabel(interestLabel, positiveKey);
      setTranslatedLabel(notInterestedLabel, vote === "not_interested" ? "wordSolitaire.notInterestedRecorded" : "wordSolitaire.notInterested");
    }

    function castVote(choice) {
      const existingVote = vote || storedVote();
      if (existingVote) {
        vote = existingVote;
        renderVote();
        return;
      }
      // Lock synchronously, before tracking, to prevent double clicks.
      vote = choice;
      try {
        window.localStorage.setItem(storageKey, choice);
      } catch (_) {
        // Keep the in-memory lock when browser storage is unavailable.
      }
      renderVote();
      track(choice === "interest" ? "word_solitaire_interest_clicked" : "word_solitaire_not_interested_clicked");
    }
    interest?.addEventListener("click", () => castVote("interest"));
    notInterested?.addEventListener("click", () => castVote("not_interested"));
    window.addEventListener("storage", (event) => {
      if (event.key === storageKey && validVote(event.newValue)) {
        vote = event.newValue;
        renderVote();
      } else if (event.key === legacyStorageKey && event.newValue === "1") {
        vote = storedVote() || vote || "interest";
        renderVote();
      }
    });
    window.addEventListener("apritouch:languagechange", renderVote);
    renderVote();

    function observeBanner() {
      const viewTarget = banner.querySelector(".ws-promo__copy") || banner;
      let viewed = false;
      let observer;
      function recordView() {
        if (viewed || banner.inert || document.visibilityState === "hidden") return;
        viewed = true;
        track("word_solitaire_banner_view");
        observer?.disconnect();
        banner.removeEventListener("slidevisible", checkVisibility);
        window.removeEventListener("scroll", checkVisibility);
        window.removeEventListener("resize", checkVisibility);
        document.removeEventListener("visibilitychange", checkVisibility);
      }
      function checkVisibility() {
        const rect = viewTarget.getBoundingClientRect();
        const visibleWidth = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
        const visibleHeight = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
        if (rect.width * rect.height > 0 && visibleWidth * visibleHeight / (rect.width * rect.height) >= 0.35) recordView();
      }
      if ("IntersectionObserver" in window) {
        observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.35)) recordView();
        }, { threshold: 0.35 });
        observer.observe(viewTarget);
      } else {
        window.addEventListener("scroll", checkVisibility, { passive: true });
        window.addEventListener("resize", checkVisibility);
        checkVisibility();
      }
      banner.addEventListener("slidevisible", checkVisibility);
      document.addEventListener("visibilitychange", checkVisibility);
    }
    if (!isOneWord) {
      document.addEventListener("click", event => {
        const link = event.target.closest("[data-solitaire-play], [data-solitaire-apple]");
        if (!link) return;
        track(link.hasAttribute("data-solitaire-play") ? "word_solitaire_google_play_clicked" : "app_store_click");
      });
      const notify = banner.querySelector("[data-ios-notify]");
      const signup = banner.querySelector("[data-ios-signup]");
      notify?.addEventListener("click", () => {
        signup.hidden = !signup.hidden;
        notify.setAttribute("aria-expanded", String(!signup.hidden));
        if (!signup.hidden) {
          track("word_solitaire_ios_notify_clicked");
          signup.querySelector("input[type=email]")?.focus();
        }
      });
    }
    if (surface === "game_page") track("word_solitaire_page_view");
    else observeBanner();

    function prepareDialog(dialog, closeSelector, onClose) {
      let previousOverflow = "";
      let opener;
      dialog.querySelector(closeSelector)?.addEventListener("click", () => dialog.close());
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
      });
      // Native dialog Escape handling also dispatches close.
      dialog.addEventListener("close", () => {
        onClose?.();
        document.body.style.overflow = previousOverflow;
        opener?.focus({ preventScroll: true });
      });
      return (trigger) => {
        if (dialog.open) return false;
        opener = trigger;
        previousOverflow = document.body.style.overflow;
        dialog.showModal();
        document.body.style.overflow = "hidden";
        return true;
      };
    }

    const dialog = isOneWord ? null : document.getElementById("word-solitaire-video");
    const videoButtons = banner.querySelectorAll("[data-ws-video-open]");
    const video = dialog?.querySelector("[data-ws-video]");
    const videoError = dialog?.querySelector("[data-ws-video-error]");
    if (dialog && video) {
      const openDialog = prepareDialog(dialog, "[data-ws-video-close]", () => {
        video.pause();
        try { video.currentTime = 0; } catch (_) { /* Metadata may not be available yet. */ }
      });
      videoButtons.forEach((button) => button.addEventListener("click", () => {
        if (!openDialog(button)) return;
        track("word_solitaire_video_clicked");
        if (!video.getAttribute("src")) {
          video.src = video.dataset.src;
          video.load();
        }
        if (videoError) videoError.hidden = !video.error;
        const playback = video.play();
        playback?.then(() => {
          if (!dialog.open) video.pause();
        }).catch(() => {
          // A blocked autoplay request leaves the native play control usable.
          if (video.error && videoError) videoError.hidden = false;
        });
      }));
      video.addEventListener("error", () => {
        if (videoError) videoError.hidden = false;
      });
    }

    const inlineVideo = banner.querySelector("[data-ws-inline-video]");
    const inlineVideoButton = banner.querySelector("[data-ws-inline-video-open]");
    const inlineVideoError = banner.querySelector("[data-ws-inline-video-error]");
    if (inlineVideo && inlineVideoButton) {
      let started = false;
      let pageHidden = false;
      inlineVideoButton.addEventListener("click", () => {
        if (started) return;
        started = true;
        inlineVideo.hidden = false;
        inlineVideoButton.hidden = true;
        inlineVideo.focus({ preventScroll: true });
        track("word_solitaire_video_clicked");
        if (!inlineVideo.getAttribute("src")) {
          inlineVideo.src = inlineVideo.dataset.src;
          inlineVideo.load();
        }
        if (inlineVideoError) inlineVideoError.hidden = !inlineVideo.error;
        // Count this activation once; native play/pause controls add no duplicate event.
        const playback = inlineVideo.play();
        playback?.then(() => {
          if (pageHidden) inlineVideo.pause();
        }).catch(() => {
          if (inlineVideo.error && inlineVideoError) inlineVideoError.hidden = false;
        });
      });
      inlineVideo.addEventListener("error", () => {
        if (inlineVideoError) inlineVideoError.hidden = false;
      });
      window.addEventListener("pagehide", () => {
        pageHidden = true;
        inlineVideo.pause();
      });
      window.addEventListener("pageshow", () => { pageHidden = false; });
    }

    const imageDialog = banner.id === "oneword-promo" ? null : document.getElementById("word-solitaire-image");
    const previewImage = imageDialog?.querySelector("[data-ws-image]");
    const imageCaption = imageDialog?.querySelector("[data-ws-image-caption]");
    if (imageDialog && previewImage) {
      const openImage = prepareDialog(imageDialog, "[data-ws-image-close]");
      let imageKey;
      function translateImage() {
        if (!imageKey) return;
        const caption = window.ApriTouchI18n?.t(imageKey);
        if (caption) {
          previewImage.alt = caption;
          if (imageCaption) imageCaption.textContent = caption;
        }
      }
      banner.querySelectorAll("[data-ws-image-open]").forEach((button) => {
        button.addEventListener("click", () => {
          if (!button.dataset.wsImageSrc || !openImage(button)) return;
          imageKey = button.dataset.wsImageKey;
          previewImage.src = button.dataset.wsImageSrc;
          previewImage.alt = button.querySelector("img")?.alt || "";
          if (imageCaption) {
            imageCaption.textContent = previewImage.alt;
            if (imageKey) imageCaption.dataset.i18n = imageKey;
          }
          translateImage();
        });
      });
      window.addEventListener("apritouch:languagechange", translateImage);
    }

    const gallery = banner.querySelector("[data-ws-gallery]");
    if (gallery) {
      const previous = banner.querySelector("[data-ws-gallery-prev]");
      const next = banner.querySelector("[data-ws-gallery-next]");
      function updateNavigation() {
        if (previous) previous.disabled = gallery.scrollLeft <= 2;
        if (next) next.disabled = gallery.scrollLeft + gallery.clientWidth >= gallery.scrollWidth - 2;
      }
      function moveGallery(direction) {
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        gallery.scrollBy({ left: direction * Math.max(200, gallery.clientWidth * 0.8), behavior: reduceMotion ? "instant" : "smooth" });
      }
      previous?.addEventListener("click", () => moveGallery(-1));
      next?.addEventListener("click", () => moveGallery(1));
      gallery.addEventListener("scroll", updateNavigation, { passive: true });
      gallery.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        moveGallery(event.key === "ArrowLeft" ? -1 : 1);
      });
      gallery.querySelectorAll("img").forEach((item) => item.addEventListener("load", updateNavigation));
      window.addEventListener("resize", updateNavigation);
      if ("ResizeObserver" in window) new ResizeObserver(updateNavigation).observe(gallery);
      updateNavigation();
    }

    const form = banner.querySelector("[data-ws-form]");
    const email = form?.querySelector('[type="email"]');
    const emailError = banner.querySelector("[data-ws-email-error]");
    const consent = form?.querySelector('[type="checkbox"]');
    const consentError = banner.querySelector("[data-ws-consent-error]");
    const signupStatus = banner.querySelector("[data-ws-signup-status]");
    if (form && email && consent) {
      if (isOneWord && !window.ApriTouchConfig?.onewordSignup?.gameId) {
        form.hidden = true;
        const divider = banner.querySelector(".ws-game-or");
        if (divider) divider.hidden = true;
        setTranslatedLabel(banner.querySelector("#ws-game-email-title, #ow-email-title"), "oneword.unavailable");
        return;
      }
      let touched = false;
      let consentTouched = false;
      let started = false;
      let submitted = false;
      let pending = false;
      let saved = false;
      const submit = form.querySelector('[type="submit"]');
      form.noValidate = true;
      if (submit) submit.disabled = false;
      function validateEmail() {
        const valid = email.value.trim() !== "" && email.validity.valid;
        const invalid = touched && !valid;
        email.setAttribute("aria-invalid", String(invalid));
        if (emailError) emailError.hidden = !invalid;
        return valid;
      }
      function validateConsent() {
        const invalid = consentTouched && !consent.checked;
        consent.setAttribute("aria-invalid", String(invalid));
        if (consentError) consentError.hidden = !invalid;
        return consent.checked;
      }
      function hideSignupStatus() {
        if (signupStatus) signupStatus.hidden = true;
      }
      function renderSignupState(state) {
        form.dataset.state = state;
        form.setAttribute("aria-busy", String(state === "saving"));
        const locked = state === "saving" || state === "success";
        email.disabled = locked;
        consent.disabled = locked;
        if (submit) {
          submit.disabled = locked;
          setTranslatedLabel(submit, state === "saving" ? "wordSolitaire.emailSaving" : state === "success" ? "wordSolitaire.emailSaved" : "wordSolitaire.subscribe");
        }
        if (signupStatus) {
          signupStatus.dataset.state = state === "saving" ? "pending" : state;
          setTranslatedLabel(signupStatus, state === "saving" ? "wordSolitaire.emailSaving" : state === "success" ? (isOneWord ? "wordSolitaire.emailSuccess" : "solitaireRelease.emailSuccess") : "wordSolitaire.emailFailed");
          signupStatus.hidden = false;
        }
      }
      email.addEventListener("blur", () => { touched = true; validateEmail(); });
      email.addEventListener("input", () => {
        hideSignupStatus();
        validateEmail();
        if (!started) {
          started = true;
          track("word_solitaire_email_started");
        }
      });
      consent.addEventListener("change", () => {
        hideSignupStatus();
        consentTouched = true;
        validateConsent();
      });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (pending || saved) return;
        hideSignupStatus();
        touched = true;
        consentTouched = true;
        const validEmail = validateEmail();
        const validConsent = validateConsent();
        if (!validEmail || !validConsent) {
          (validEmail ? consent : email).focus();
          return;
        }
        pending = true;
        const address = email.value.trim();
        renderSignupState("saving");
        if (!submitted) {
          submitted = true;
          track("word_solitaire_email_submit");
        }
        try {
          const result = await submitReleaseNotification({ email: address, consent: consent.checked, isOneWord, storagePrefix });
          saved = result.success === true;
          renderSignupState("success");
          // Retrying an address already registered on this browser must not
          // count as another new subscription. No address or IDs enter GA.
          if (result.newRegistration) track(isOneWord ? "oneword_email_subscribed" : "word_solitaire_ios_email_subscribed");
        } catch (_) {
          // Do not display API messages: they can contain submitted identifiers.
          // A timeout can happen after a save; the same IDs make retry safe.
          renderSignupState("error");
        } finally {
          pending = false;
        }
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setupPromo, { once: true });
  else setupPromo();
})();
