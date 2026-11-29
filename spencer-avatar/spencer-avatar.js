/* "Talk to Spencer" launcher — self-hosted on each of Spencer's sites.
 *
 * Adds a floating button with Spencer's portrait. Clicking it (or any element
 * with a data-spencer-avatar attribute) opens Spencer's live AI avatar in a
 * panel framed from https://spencerteague.com/embed/. The frame is created on
 * open and removed on close, so nothing loads, and no microphone or voice
 * session runs, until a visitor asks for it.
 *
 * Host requirements: this file, spencer-avatar.css and spencer-avatar.jpg in
 * one folder; CSP frame-src https://spencerteague.com; and, where the site
 * sends a Permissions-Policy, microphone=(self "https://spencerteague.com").
 * Canonical copy: spencerteague.com/embed/launcher/ (repo spencerteague-com).
 */
(() => {
  "use strict";
  if (window.SpencerAvatar) return;

  const EMBED_ORIGIN = "https://spencerteague.com";
  const EMBED_URL = `${EMBED_ORIGIN}/embed/`;
  const script = document.currentScript;
  const base = new URL(".", (script && script.src) || window.location.href).href;
  const label = (script && script.dataset.label) || "Talk to Spencer";

  const hostEl = document.createElement("div");
  hostEl.id = "spencer-avatar";
  const root = hostEl.attachShadow({ mode: "open" });

  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = `${base}spencer-avatar.css`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "launcher";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", `${label}: open Spencer Teague's AI avatar`);
  const face = document.createElement("img");
  face.src = `${base}spencer-avatar.jpg`;
  face.alt = "";
  face.width = 44;
  face.height = 44;
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "label";
  text.textContent = label;
  button.append(face, dot, text);

  const panel = document.createElement("div");
  panel.className = "panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Spencer Teague's AI avatar");
  panel.hidden = true;

  root.append(css, panel, button);

  let frame = null;
  let opener = null;

  function open() {
    if (!panel.hidden) return;
    opener = document.activeElement;
    if (!frame) {
      frame = document.createElement("iframe");
      frame.title = "Spencer Teague's AI avatar";
      frame.allow = "microphone; autoplay";
      frame.referrerPolicy = "strict-origin";
      frame.src = `${EMBED_URL}?host=${encodeURIComponent(window.location.origin)}`;
      panel.append(frame);
    }
    panel.hidden = false;
    hostEl.dataset.open = "true";
    button.setAttribute("aria-expanded", "true");
    try { frame.focus(); } catch { /* ignore */ }
  }

  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    delete hostEl.dataset.open;
    button.setAttribute("aria-expanded", "false");
    // Removing the frame ends any live voice session and releases the mic.
    if (frame) {
      frame.remove();
      frame = null;
    }
    const back = opener && opener.isConnected ? opener : button;
    opener = null;
    try { back.focus(); } catch { /* ignore */ }
  }

  button.addEventListener("click", () => (panel.hidden ? open() : close()));

  window.addEventListener("message", (event) => {
    if (event.origin !== EMBED_ORIGIN || !frame || event.source !== frame.contentWindow) return;
    if (event.data && event.data.type === "spencer-avatar:close") close();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) close();
  });

  document.addEventListener("click", (event) => {
    const trigger = event.target && event.target.closest && event.target.closest("[data-spencer-avatar]");
    if (!trigger) return;
    event.preventDefault();
    open();
  });

  window.SpencerAvatar = { open, close };

  const mount = () => document.body.append(hostEl);
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
