import {
  submitContactRequest,
  type ContactFieldError,
  type ContactFieldValues,
} from "./contactForm.ts";

interface TurnstileRenderOptions {
  sitekey: string;
  theme: "light" | "dark";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
}

interface TurnstileApi {
  render: (element: HTMLElement, options: TurnstileRenderOptions) => string;
  remove: (widgetId: string) => void;
  reset: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    onContactTurnstileLoad?: () => void;
  }
}

const FIELD_PATHS = ["name", "email", "subject", "message"] as const;

function theme(): "light" | "dark" {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function valuesFrom(form: HTMLFormElement): ContactFieldValues {
  const data = new FormData(form);
  return {
    name: String(data.get("name") ?? ""),
    email: String(data.get("email") ?? ""),
    subject: String(data.get("subject") ?? ""),
    message: String(data.get("message") ?? ""),
    honeypot: String(data.get("honeypot") ?? ""),
  };
}

function setFieldErrors(
  form: HTMLFormElement,
  errors: ContactFieldError[],
): void {
  for (const path of FIELD_PATHS) {
    const input = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[name="${path}"]`,
    );
    const slot = form.querySelector<HTMLElement>(`[data-error-for="${path}"]`);
    const message = errors.find((error) => error.path === path)?.message ?? "";
    if (slot) {
      slot.textContent = message;
      slot.hidden = message.length === 0;
    }
    input?.setAttribute("aria-invalid", message ? "true" : "false");
  }
}

function setBanner(message: string): void {
  const banner = document.getElementById("contact-error");
  if (!banner) return;
  banner.textContent = message;
  banner.hidden = message.length === 0;
  if (message) banner.focus();
}

function renderTurnstile(form: HTMLFormElement): void {
  const container = document.getElementById("contact-turnstile");
  const sitekey = form.dataset.siteKey ?? "";
  const api = window.turnstile;
  if (!container || !sitekey || !api) return;
  const existing = container.dataset.widgetId;
  if (existing) {
    api.remove(existing);
    delete container.dataset.widgetId;
  }
  delete form.dataset.turnstileToken;
  const widgetId = api.render(container, {
    sitekey,
    theme: theme(),
    callback: (token) => {
      form.dataset.turnstileToken = token;
    },
    "expired-callback": () => {
      delete form.dataset.turnstileToken;
    },
    "error-callback": () => {
      delete form.dataset.turnstileToken;
    },
  });
  container.dataset.widgetId = widgetId;
}

function watchTheme(render: () => void): void {
  const root = document.documentElement;
  if (root.dataset.contactThemeWatch === "true") return;
  root.dataset.contactThemeWatch = "true";
  let current = theme();
  const observer = new MutationObserver(() => {
    const next = theme();
    if (next === current) return;
    current = next;
    render();
  });
  observer.observe(root, { attributes: true, attributeFilter: ["class"] });
}

function showSuccess(form: HTMLFormElement): void {
  form.hidden = true;
  const success = document.getElementById("contact-success");
  if (!success) return;
  success.hidden = false;
  success.focus();
}

function resetForm(form: HTMLFormElement): void {
  form.reset();
  form.hidden = false;
  delete form.dataset.turnstileToken;
  setFieldErrors(form, []);
  setBanner("");
  const success = document.getElementById("contact-success");
  if (success) success.hidden = true;
  const container = document.getElementById("contact-turnstile");
  const widgetId = container?.dataset.widgetId;
  if (widgetId && window.turnstile) window.turnstile.reset(widgetId);
  form.querySelector<HTMLElement>('[name="name"]')?.focus();
}

export function bindContactForm(root: ParentNode = document): void {
  const form = root.querySelector<HTMLFormElement>("#contact-form");
  if (!form || form.dataset.bound === "true") return;
  form.dataset.bound = "true";

  const render = () => {
    const current = document.getElementById("contact-form");
    if (current instanceof HTMLFormElement) renderTurnstile(current);
  };
  const host = document.documentElement;
  if (host.dataset.contactTurnstileListen !== "true") {
    host.dataset.contactTurnstileListen = "true";
    document.addEventListener("contact-turnstile-ready", render);
  }
  render();
  watchTheme(render);

  document.getElementById("contact-again")?.addEventListener("click", () => {
    const current = document.getElementById("contact-form");
    if (current instanceof HTMLFormElement) resetForm(current);
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void send(form);
  });
}

async function send(form: HTMLFormElement): Promise<void> {
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]');
  if (submit) {
    submit.disabled = true;
    submit.textContent = "Sending…";
  }
  setBanner("");
  const result = await submitContactRequest({
    apiBase: form.dataset.apiBase ? form.dataset.apiBase : null,
    values: valuesFrom(form),
    turnstileToken: form.dataset.turnstileToken ?? "",
  });
  if (submit) {
    submit.disabled = form.dataset.ready !== "true";
    submit.textContent = "Send";
  }
  if (result.ok) {
    setFieldErrors(form, []);
    showSuccess(form);
    return;
  }
  setFieldErrors(form, result.fieldErrors);
  setBanner(result.message);
  const container = document.getElementById("contact-turnstile");
  const widgetId = container?.dataset.widgetId;
  if (widgetId && window.turnstile && result.status === 403) {
    delete form.dataset.turnstileToken;
    window.turnstile.reset(widgetId);
  }
}
