(function () {
  const games = window.ApriTouchGames || window.games || [];
  const i18n = window.ApriTouchI18n;
  const basePath = document.body ? document.body.dataset.base || "" : "";

  function currentLanguage() {
    return i18n ? i18n.getLanguage() : "en";
  }

  function translate(key, vars) {
    return i18n ? i18n.t(key, vars) : key;
  }

  function resolveUrl(url) {
    if (!url || url === "#") return "#";
    if (/^(https?:|mailto:|tel:|#)/i.test(url)) return url;
    return `${basePath}${url}`;
  }

  function localizeUrl(url) {
    return i18n ? i18n.localizeUrl(url, currentLanguage()) : url;
  }

  function escapeHtml(value) {
    if (i18n) return i18n.escapeHtml(value);
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function gameText(game, field) {
    const language = currentLanguage();
    return game.i18n?.[language]?.[field] || game.i18n?.en?.[field] || game[field] || "";
  }

  function localizeStoreUrl(url) {
    const resolved = resolveUrl(url);
    if (!/^https:\/\/play\.google\.com\//i.test(resolved)) return resolved;
    const storeUrl = new URL(resolved);
    storeUrl.searchParams.set("hl", currentLanguage());
    return storeUrl.toString();
  }

  function renderFooterLinks() {
    const links = window.ApriTouchConfig?.footerLinks || [];
    document.querySelectorAll("[data-footer-link]").forEach((anchor) => {
      const link = links.find((item) => item.id === anchor.dataset.footerLink);
      if (!link) return;
      anchor.href = localizeStoreUrl(link.url);
      anchor.querySelector("span").textContent = link.name;
    });
  }

  function renderStoreLinks(game, className) {
    const classes = className ? ` ${className}` : "";
    const links = [];

    const solitaire = game.id === "word-solitaire";
    const playAttribute = solitaire ? " data-solitaire-play" : "";
    if (game.googlePlayUrl && game.googlePlayUrl !== "#") {
      links.push(`<a class="btn btn-store${classes}"${playAttribute} href="${escapeHtml(localizeStoreUrl(game.googlePlayUrl))}">${escapeHtml(translate(solitaire ? "solitaireRelease.playButton" : "common.googlePlay"))}</a>`);
    }

    if (game.appStoreUrl && game.appStoreUrl !== "#") {
      links.push(`
        <a
          class="btn btn-store${classes}"
          href="${resolveUrl(game.appStoreUrl)}"
          onclick="gtag('event', 'app_store_click', {
            game_name: '${escapeHtml(game.id)}',
            store: 'app_store',
            transport_type: 'beacon'
          });"
        >
          ${escapeHtml(translate("common.appStore"))}
        </a>
      `);
    } else if (solitaire) {
      links.push(`<button type="button" class="btn store-pending" disabled>${escapeHtml(translate("solitaireRelease.iosSoon"))}</button>`);
    }
    return links.join("");
  }

  function renderGameCards() {
    document.querySelectorAll("[data-games-grid]").forEach((grid) => {
      grid.innerHTML = games.map((game) => {
        const pageUrl = localizeUrl(resolveUrl(game.pageUrl));
        return `
          <article class="game-card">
            <a class="game-card__media" href="${pageUrl}" aria-label="${escapeHtml(translate("common.learnMoreAbout", { name: gameText(game, "name") }))}">
              <img class="game-card__logo" src="${resolveUrl(game.logo)}" alt="${escapeHtml(gameText(game, "name"))} logo" loading="lazy">
              <img class="game-card__icon" src="${resolveUrl(game.icon)}" alt="" aria-hidden="true" loading="lazy">
            </a>
            <div class="game-card__body">
              <div class="game-card__eyebrow">${escapeHtml(translate(`common.${game.status}`))}</div>
              <h3>${escapeHtml(gameText(game, "name"))}</h3>
              <p class="game-card__tagline">${escapeHtml(gameText(game, "tagline"))}</p>
              <p>${escapeHtml(gameText(game, "description"))}</p>
              <div class="button-row">
                ${renderStoreLinks(game)}
                <a class="btn btn-secondary" href="${pageUrl}">${escapeHtml(translate("common.learnMore"))}</a>
              </div>
            </div>
          </article>
        `;
      }).join("");
    });
  }

  function renderGameLists() {
    document.querySelectorAll("[data-games-list]").forEach((list) => {
      list.innerHTML = games.map((game) => `
        <li>
          <a href="${localizeUrl(resolveUrl(game.pageUrl))}">
            <img src="${resolveUrl(game.icon)}" alt="" aria-hidden="true" loading="lazy">
            <span>${escapeHtml(gameText(game, "name"))}</span>
          </a>
        </li>
      `).join("");
    });
  }

  function renderDownloadLinks() {
    document.querySelectorAll("[data-download-links]").forEach((target) => {
      const game = games.find((item) => item.id === target.dataset.downloadLinks);
      if (!game) return;
      target.innerHTML = renderStoreLinks(game, "btn-large");
    });
  }

  function renderGameDetails() {
    document.querySelectorAll("[data-game-title]").forEach((target) => {
      const game = games.find((item) => item.id === target.dataset.gameTitle);
      if (game) target.textContent = gameText(game, "name");
    });

    document.querySelectorAll("[data-game-tagline]").forEach((target) => {
      const game = games.find((item) => item.id === target.dataset.gameTagline);
      if (game) target.textContent = gameText(game, "tagline");
    });

    document.querySelectorAll("[data-game-description]").forEach((target) => {
      const game = games.find((item) => item.id === target.dataset.gameDescription);
      if (game) target.textContent = gameText(game, "pageDescription");
    });
  }

  function renderSolitaireRelease() {
    const game = games.find(item => item.id === "word-solitaire");
    if (!game) return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const released = Boolean(game.appStoreUrl && game.appStoreUrl !== "#");
    document.querySelectorAll("[data-solitaire-release]").forEach(root => {
      root.dataset.platform = ios ? "ios" : /Android/i.test(navigator.userAgent) ? "android" : "desktop";
      const play = root.querySelector("[data-solitaire-play]");
      play.href = localizeStoreUrl(game.googlePlayUrl);
      const apple = root.querySelector("[data-solitaire-apple]");
      const notify = root.querySelector("[data-ios-notify]");
      if (released) {
        apple.href = game.appStoreUrl;
        apple.hidden = false;
        notify.hidden = true;
        root.querySelector("[data-ios-signup]").hidden = true;
        root.querySelectorAll("[data-both-stores]").forEach(label => {
          label.textContent = translate("solitaireRelease." + label.dataset.bothStores);
        });
      }
    });
  }

  function renderGames() {
    renderGameCards();
    renderGameLists();
    renderDownloadLinks();
    renderGameDetails();
    renderFooterLinks();
    renderSolitaireRelease();
  }

  function setupNavigation() {
    const burger = document.querySelector(".burger");
    const nav = document.querySelector(".primary-nav");
    const closeBtn = document.querySelector(".nav-close");

    if (!burger || !nav || !closeBtn) return;

    function closeMenu() {
      nav.classList.remove("active");
      document.body.classList.remove("nav-open");
      burger.setAttribute("aria-expanded", "false");
    }

    burger.addEventListener("click", () => {
      nav.classList.add("active");
      document.body.classList.add("nav-open");
      burger.setAttribute("aria-expanded", "true");
    });

    closeBtn.addEventListener("click", closeMenu);

    nav.addEventListener("click", (event) => {
      if (event.target.closest("a, [data-lang-option]")) closeMenu();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderGames();
    setupNavigation();
  });

  window.addEventListener("apritouch:languagechange", renderGames);
})();
