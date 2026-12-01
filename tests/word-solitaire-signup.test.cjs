"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto, createHash } = require("node:crypto");

const projectRoot = path.resolve(__dirname, "..");
const sources = ["site-config.js", "i18n.js", "word-solitaire-promo.js"].map((name) => ({
  name,
  code: fs.readFileSync(path.join(projectRoot, "js", name), "utf8")
}));
const gameId = "d636ca47-6411-45ab-986b-bccd397838df";
const endpoint = "https://apritouchgamesb8a51d82-games-api.functions.fnc.nl-ams.scw.cloud/api/v1.0/PlayerRegistration/signup?hintsCount=0";
const guidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class Element {
  constructor() {
    this.listeners = new Map();
    this.selectors = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this.hidden = true;
    this.disabled = false;
    this.value = "";
    this.checked = false;
    this.validity = { valid: false };
    this.textContent = "";
  }
  addEventListener(name, handler) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(handler);
  }
  emit(name, extra = {}) {
    return Promise.all((this.listeners.get(name) || []).map((handler) => handler({
      type: name, target: this, preventDefault() {}, ...extra
    })));
  }
  dispatchEvent(event) { void this.emit(event.type, event); }
  querySelector(selector) { return this.selectors.get(selector) || null; }
  querySelectorAll() { return []; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  focus() { this.focused = true; }
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function response(body = { success: true, gameExist: false }, ok = true) {
  return { ok, json: async () => body };
}

// Every fetch and timer is replaced here. These tests cannot contact the API.
function fixture({ responses = [], storage = new Map(), storageDenied = false, fallbackGuid = false } = {}) {
  const window = new Element();
  const document = new Element();
  const banner = new Element();
  const elements = {};
  const requests = [];
  const events = [];
  const writes = [];
  const timers = new Map();
  const requestWaiters = [];
  let timerSequence = 0;
  window.location = new URL("https://apritouch.com/games/word-solitaire.html?lang=hy");
  window.history = { replaceState: (_state, _unused, url) => { window.location = new URL(url); } };
  window.localStorage = {
    getItem(key) { if (storageDenied) throw new Error("Denied"); return storage.get(key) ?? null; },
    setItem(key, value) {
      if (storageDenied) throw new Error("Denied");
      storage.set(key, value);
      writes.push([key, value]);
    }
  };
  window.crypto = fallbackGuid ? {
    subtle: webcrypto.subtle,
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto)
  } : webcrypto;
  window.gtag = (...args) => events.push(args);
  window.setTimeout = (callback, delay) => {
    const id = ++timerSequence;
    timers.set(id, { callback, delay });
    return id;
  };
  window.clearTimeout = (id) => timers.delete(id);
  window.fetch = (url, options) => {
    const request = { url, options, body: JSON.parse(options.body) };
    requests.push(request);
    requestWaiters.splice(0).forEach((waiter) => waiter.resolve(request));
    const reply = responses.shift();
    if (reply instanceof Error) return Promise.reject(reply);
    if (typeof reply === "function") return reply(request);
    return Promise.resolve(reply || response());
  };
  document.readyState = "complete";
  document.body = new Element();
  document.body.dataset.base = "../";
  document.documentElement = new Element();
  document.getElementById = (id) => id === "word-solitaire-promo" ? banner : null;
  document.querySelectorAll = (selector) => selector === "[data-i18n]"
    ? Object.values(elements).filter((element) => element.dataset.i18n)
    : [];
  banner.dataset.wsSurface = "game_page";
  const add = (name, selector, owner = banner) => {
    const element = new Element();
    elements[name] = element;
    owner.selectors.set(selector, element);
    return element;
  };
  add("form", "[data-ws-form]");
  add("email", "#word-solitaire-email");
  add("emailError", "[data-ws-email-error]");
  add("consent", "#word-solitaire-consent");
  add("consentError", "[data-ws-consent-error]");
  add("status", "[data-ws-signup-status]");
  add("submit", '[type="submit"]', elements.form).disabled = true;
  add("interest", "[data-ws-interest]");
  add("interestLabel", "[data-ws-interest-label]");
  const context = vm.createContext({
    window, document, URL, URLSearchParams, AbortController, TextEncoder,
    localStorage: window.localStorage,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } }
  });
  sources.forEach(({ name, code }) => vm.runInContext(code, context, { filename: name }));
  return {
    window, elements, requests, events, writes, storage, timers,
    nextRequest() { const waiter = deferred(); requestWaiters.push(waiter); return waiter.promise; },
    fill(email = "tester@example.com", consent = true, valid = true) {
      elements.email.value = email;
      elements.email.validity.valid = valid;
      elements.consent.checked = consent;
    },
    submit() { return elements.form.emit("submit"); },
    count(name) { return events.filter((event) => event[1] === name).length; }
  };
}

function assertError(f) {
  assert.equal(f.elements.form.dataset.state, "error");
  assert.equal(f.elements.form.getAttribute("aria-busy"), "false");
  assert.equal(f.elements.status.hidden, false);
  assert.equal(f.elements.status.dataset.i18n, "wordSolitaire.emailFailed");
  assert.equal(f.elements.status.textContent, f.window.ApriTouchI18n.t("wordSolitaire.emailFailed"));
  assert.equal(f.elements.email.disabled, false);
  assert.equal(f.elements.consent.disabled, false);
  assert.equal(f.elements.submit.disabled, false);
  assert.equal(f.count("word_solitaire_email_subscribed"), 0);
  assert.equal(f.timers.size, 0);
}

test("sends the exact API contract and confirms only a successful response", async () => {
  const f = fixture();
  f.fill("  Tester+Launch@example.com  ");
  await f.submit();
  assert.equal(f.requests.length, 1);
  const request = f.requests[0];
  assert.equal(request.url, endpoint);
  assert.equal(request.options.method, "POST");
  assert.deepEqual(JSON.parse(JSON.stringify(request.options.headers)), { "Content-Type": "application/json", Game: gameId });
  assert.equal(request.options.credentials, "omit");
  assert.equal(request.options.referrerPolicy, "no-referrer");
  assert.ok(request.options.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(request.body).sort(), ["birthDayRange", "deviceUniqueIdentifier", "gameId", "playerId", "username"]);
  assert.equal(request.body.gameId, gameId);
  assert.equal(request.body.username, "Tester+Launch@example.com");
  assert.equal(request.body.birthDayRange, "18-65");
  assert.match(request.body.playerId, guidV4);
  assert.match(request.body.deviceUniqueIdentifier, guidV4);
  assert.notEqual(request.body.playerId, request.body.deviceUniqueIdentifier);
  assert.equal(f.elements.form.dataset.state, "success");
  assert.equal(f.elements.status.dataset.i18n, "wordSolitaire.emailSuccess");
  assert.equal(f.count("word_solitaire_email_subscribed"), 1);
  assert.equal(f.timers.size, 0);
  await f.submit();
  assert.equal(f.requests.length, 1, "saved form cannot send or count twice");
  assert.equal(f.count("word_solitaire_email_subscribed"), 1);
});

test("does not count an ambiguous registration flag as a new subscription", async () => {
  for (const gameExist of [undefined, null, "false"]) {
    const f = fixture({ responses: [response({ success: true, gameExist })] });
    f.fill(); await f.submit();
    assert.equal(f.elements.form.dataset.state, "success");
    assert.equal(f.count("word_solitaire_email_subscribed"), 0);
  }
});

for (const [name, reply] of [
  ["success false", response({ success: false })],
  ["truthy string success", response({ success: "true" })],
  ["truthy numeric success", response({ success: 1 })],
  ["missing success", response({ gameExist: false })],
  ["null JSON", response(null)],
  ["HTTP 500 despite success true", response({ success: true }, false)],
  ["non-JSON response", { ok: true, json: async () => { throw new SyntaxError("private@example.com was not JSON"); } }],
  ["network rejection", new Error("private@example.com network failure")]
]) {
  test("shows a retryable error for " + name, async () => {
    const f = fixture({ responses: [reply] });
    f.fill();
    await f.submit();
    assertError(f);
    assert.doesNotMatch(f.elements.status.textContent, /private@example\.com/);
  });
}

test("aborts a request after its timeout and does not report a save", async () => {
  const f = fixture({ responses: [(request) => new Promise((_resolve, reject) => {
    request.options.signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
  })] });
  f.fill();
  const nextRequest = f.nextRequest();
  const submission = f.submit();
  const request = await nextRequest;
  assert.equal(f.timers.size, 1);
  const timer = [...f.timers.values()][0];
  assert.equal(timer.delay, 20000);
  timer.callback();
  await submission;
  assert.equal(request.options.signal.aborted, true);
  assertError(f);
});

test("locks fields immediately and suppresses duplicate pending submissions", async () => {
  const gate = deferred();
  const f = fixture({ responses: [() => gate.promise] });
  f.fill();
  const nextRequest = f.nextRequest();
  const submission = f.submit();
  assert.equal(f.elements.form.dataset.state, "saving");
  assert.equal(f.elements.form.getAttribute("aria-busy"), "true");
  assert.equal(f.elements.email.disabled, true);
  assert.equal(f.elements.consent.disabled, true);
  assert.equal(f.elements.submit.disabled, true);
  await f.submit();
  await nextRequest;
  await f.submit();
  assert.equal(f.requests.length, 1);
  assert.equal(f.count("word_solitaire_email_subscribed"), 0);
  assert.equal(f.count("word_solitaire_email_submit"), 1);
  gate.resolve(response());
  await submission;
  assert.equal(f.elements.form.dataset.state, "success");
  assert.equal(f.elements.email.disabled, true);
});

test("invalid addresses and missing consent cannot call the API", async () => {
  const f = fixture();
  for (const [address, consent, valid] of [["", true, true], ["not-an-email", true, false], ["ok@example.com", false, true]]) {
    f.fill(address, consent, valid);
    await f.submit();
    assert.equal(f.requests.length, 0);
    assert.equal(f.writes.length, 0);
    assert.equal(f.count("word_solitaire_email_submit"), 0);
    assert.equal(f.count("word_solitaire_email_subscribed"), 0);
  }
  assert.equal(f.elements.consentError.hidden, false);
  assert.equal(f.elements.interest.disabled, false, "email form does not require or cast a vote");
});

test("retry normalizes the address for identity, but a different address gets new IDs", async () => {
  const f = fixture({ responses: [response({ success: false }), response({ success: false }), response()] });
  f.fill("One@example.com"); await f.submit();
  f.fill("  one@EXAMPLE.COM  "); await f.submit();
  f.fill("two@example.com"); await f.submit();
  const [first, retry, different] = f.requests.map((request) => request.body);
  assert.equal(first.playerId, retry.playerId);
  assert.equal(first.deviceUniqueIdentifier, retry.deviceUniqueIdentifier);
  assert.equal(retry.username, "one@EXAMPLE.COM", "request uses the trimmed entered address");
  assert.notEqual(first.playerId, different.playerId);
  assert.notEqual(first.deviceUniqueIdentifier, different.deviceUniqueIdentifier);
  assert.equal(f.count("word_solitaire_email_submit"), 1);
  assert.equal(f.count("word_solitaire_email_subscribed"), 1);
});

test("reload reuses address-specific IDs without counting an existing game as a new subscription", async () => {
  const storage = new Map();
  const first = fixture({ storage }); first.fill(); await first.submit();
  const reload = fixture({ storage, responses: [response({ success: true, gameExist: true })] });
  reload.fill(); await reload.submit();
  assert.equal(reload.requests[0].body.playerId, first.requests[0].body.playerId);
  assert.equal(reload.requests[0].body.deviceUniqueIdentifier, first.requests[0].body.deviceUniqueIdentifier);
  assert.equal(reload.elements.form.dataset.state, "success");
  assert.equal(reload.count("word_solitaire_email_subscribed"), 0);
});

test("storage and analytics contain no raw email, consent, or registration IDs in events", async () => {
  const f = fixture();
  const email = "Privacy.Check+Case@example.com";
  f.fill(email);
  await f.elements.email.emit("input"); await f.elements.email.emit("input");
  await f.submit();
  assert.equal(f.count("word_solitaire_email_started"), 1);
  const digest = createHash("sha256").update(email.toLowerCase()).digest("hex");
  assert.deepEqual([...f.storage.keys()], ["apritouch.wordSolitaire.signup.v1." + gameId + "." + digest]);
  const saved = JSON.parse([...f.storage.values()][0]);
  assert.deepEqual(Object.keys(saved).sort(), ["deviceId", "playerId"]);
  assert.match(saved.deviceId, guidV4); assert.match(saved.playerId, guidV4);
  const serialized = JSON.stringify([...f.storage]) + JSON.stringify(f.events);
  assert.equal(serialized.toLowerCase().includes(email.toLowerCase()), false);
  assert.equal(serialized.includes("consent"), false);
  for (const event of f.events) {
    assert.deepEqual(Object.keys(event[2]).sort(), ["game_name", "language", "surface"]);
    assert.equal(event[2].surface, "game_page");
    assert.equal(JSON.stringify(event).includes(saved.playerId), false);
    assert.equal(JSON.stringify(event).includes(saved.deviceId), false);
  }
});

test("denied storage keeps retry IDs in memory", async () => {
  const f = fixture({ storageDenied: true, responses: [response({ success: false }), response()] });
  f.fill(); await f.submit(); await f.submit();
  assert.equal(f.requests[0].body.playerId, f.requests[1].body.playerId);
  assert.equal(f.requests[0].body.deviceUniqueIdentifier, f.requests[1].body.deviceUniqueIdentifier);
  assert.equal(f.writes.length, 0);
  assert.equal(f.elements.form.dataset.state, "success");
});

test("invalid stored identity is replaced, including a GUID fallback without randomUUID", async () => {
  const hash = createHash("sha256").update("tester@example.com").digest("hex");
  const key = "apritouch.wordSolitaire.signup.v1." + gameId + "." + hash;
  const storage = new Map([[key, JSON.stringify({ deviceId: "invalid", playerId: "invalid" })]]);
  const f = fixture({ storage, fallbackGuid: true });
  f.fill(); await f.submit();
  assert.match(f.requests[0].body.playerId, guidV4);
  assert.match(f.requests[0].body.deviceUniqueIdentifier, guidV4);
  assert.notEqual(f.requests[0].body.playerId, f.requests[0].body.deviceUniqueIdentifier);
});

test("real i18n updates dynamic saving, saved, success and error keys", async () => {
  const gate = deferred();
  const f = fixture({ responses: [() => gate.promise] });
  f.fill();
  const nextRequest = f.nextRequest();
  const submission = f.submit();
  await nextRequest;
  assert.equal(f.elements.submit.dataset.i18n, "wordSolitaire.emailSaving");
  assert.equal(f.elements.status.textContent, "Պահպանվում է…");
  f.window.ApriTouchI18n.setLanguage("ru");
  assert.equal(f.elements.status.textContent, "Сохраняем…");
  assert.equal(f.elements.submit.textContent, "Сохраняем…");
  gate.resolve(response()); await submission;
  assert.equal(f.elements.submit.dataset.i18n, "wordSolitaire.emailSaved");
  assert.equal(f.elements.status.dataset.i18n, "wordSolitaire.emailSuccess");
  assert.equal(f.elements.submit.textContent, "Сохранено");
  f.window.ApriTouchI18n.setLanguage("en");
  assert.equal(f.elements.submit.textContent, "Saved");
  assert.equal(f.elements.status.textContent, f.window.ApriTouchI18n.t("wordSolitaire.emailSuccess"));
  const failed = fixture({ responses: [response({ success: false })] });
  failed.fill(); await failed.submit();
  for (const lang of ["hy", "ru", "en"]) {
    failed.window.ApriTouchI18n.setLanguage(lang);
    assert.equal(failed.elements.status.textContent, failed.window.ApriTouchI18n.t("wordSolitaire.emailFailed"));
    assert.equal(failed.elements.submit.textContent, failed.window.ApriTouchI18n.t("wordSolitaire.subscribe"));
  }
});
