type Child = Node | string;

/** Eigenschaften, die Polaris-Elemente zusätzlich zu normalen Elementen haben. */
export interface Field extends HTMLElement {
  value: string;
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
  loading: boolean;
}

export function element(
  tag: string,
  attributes: Record<string, string | boolean> = {},
  ...children: Child[]
): Field {
  const node = document.createElement(tag) as Field;
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== false) node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children);
  return node;
}

export function button(
  label: string,
  onClick: () => void,
  attributes: Record<string, string> = {},
): Field {
  const node = element("s-button", attributes, label);
  node.addEventListener("click", onClick);
  return node;
}

/** Umschalter, bei dem alle Möglichkeiten nebeneinander sichtbar sind */
export function segmented<T extends string>(
  name: string,
  label: string,
  options: { value: T; label: string }[],
  current: T,
  onChange: (value: T) => void,
): HTMLFieldSetElement {
  const fieldset = document.createElement("fieldset");
  fieldset.className = "segmented";
  fieldset.setAttribute("aria-label", label);
  for (const option of options) {
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.checked = option.value === current;
    input.addEventListener("change", () => onChange(option.value));
    fieldset.append(element("label", {}, input, element("span", {}, option.label)));
  }
  return fieldset;
}

export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const banner = (tone: string, heading: string, text = ""): Field =>
  element("s-banner", { tone, heading }, text);

export function progressView(total: number) {
  const text = element("span");
  const bar = document.createElement("progress");
  bar.max = Math.max(1, total);
  const node = element("div", { class: "progress", role: "status" }, text, bar);
  const show = (label: string, loaded?: number) => {
    text.textContent = label;
    if (loaded === undefined) bar.removeAttribute("value");
    else bar.value = loaded;
  };
  return { node, show };
}

/** Grüner Knopf für die eine Hauptaktion einer Seite */
export function primaryButton(label: string): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "primary-button";
  node.textContent = label;
  return node;
}

/**
 * Leiste mit der Hauptaktion am unteren Rand. Darunter bleibt im Shopify-Admin
 * Platz frei, denn dort schwebt Sidekick über der Seite.
 */
export function actionBar(...controls: HTMLElement[]): HTMLElement {
  return element(
    "div",
    { class: "action-dock" },
    element(
      "div",
      { class: "action-bar" },
      element("div", { class: "action-controls" }, ...controls),
    ),
  );
}

/** Kurze Meldung, die von selbst verschwindet */
export function toast(text: string): void {
  const node = element("div", { class: "toast", role: "status" }, text);
  document.body.append(node);
  setTimeout(() => node.remove(), 4000);
}

interface Option<T extends string> {
  value: T;
  label: string;
}

/** Auswahlliste, auf Wunsch mit Zwischenüberschriften */
export function selectField<T extends string>(
  label: string,
  options: (Option<T> | { label: string; options: Option<T>[] })[],
  current: T,
  onChange: (value: T) => void,
): HTMLSelectElement {
  const select = document.createElement("select");
  select.className = "control";
  select.setAttribute("aria-label", label);
  const optionNode = (option: Option<T>) =>
    element("option", { value: option.value }, option.label);
  select.append(
    ...options.map((entry) =>
      "options" in entry
        ? element("optgroup", { label: entry.label }, ...entry.options.map(optionNode))
        : optionNode(entry),
    ),
  );
  select.value = current;
  select.addEventListener("change", () => onChange(select.value as T));
  return select;
}

/** Fragt nach einem kurzen Text; `null` heißt abgebrochen. */
export function promptDialog(
  title: string,
  label: string,
  value: string,
  labels: { cancel: string; confirm: string },
  noteFor: (text: string) => string,
): Promise<string | null> {
  const input = element("input", { class: "control", type: "text", maxlength: "60" });
  input.value = value;
  const note = element("p", { class: "dialog-note", role: "status" });
  const cancel = element("button", { type: "button", class: "secondary-button" }, labels.cancel);
  const confirm = primaryButton(labels.confirm);
  confirm.type = "submit";
  const text = () => input.value.trim();
  const update = () => {
    confirm.disabled = !text();
    note.textContent = noteFor(text());
  };
  input.addEventListener("input", update);
  update();
  const dialog = document.createElement("dialog");
  dialog.className = "dialog";
  dialog.setAttribute("aria-label", title);
  const form = element(
    "form",
    {},
    element("h2", {}, title),
    element("label", { class: "dialog-field" }, label, input),
    note,
    element("div", { class: "dialog-buttons" }, cancel, confirm),
  );
  dialog.append(form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    cancel.addEventListener("click", () => dialog.close());
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      dialog.close("confirmed");
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirmed" ? text() : null);
    });
    dialog.showModal();
    input.focus();
  });
}

/**
 * Fragt nach, bevor etwas geschrieben wird. Vorausgewählt ist das Abbrechen.
 * Mit `danger` muss man das Löschen zusätzlich ankreuzen.
 */
export function confirmDialog(
  title: string,
  text: string,
  labels: { cancel: string; confirm: string },
  danger?: { title: string; items: string[]; check: string },
): Promise<boolean> {
  const cancel = element("button", { type: "button", class: "secondary-button" }, labels.cancel);
  const confirm = primaryButton(labels.confirm);
  const dialog = document.createElement("dialog");
  dialog.className = "dialog";
  dialog.setAttribute("aria-label", title);
  dialog.append(element("h2", {}, title), element("p", {}, text));
  if (danger) {
    const check = element("input", { type: "checkbox" });
    confirm.disabled = true;
    confirm.classList.add("danger-button");
    check.addEventListener("change", () => (confirm.disabled = !check.checked));
    dialog.append(
      element(
        "div",
        { class: "danger" },
        element("strong", {}, danger.title),
        element("ul", {}, ...danger.items.map((item) => element("li", {}, item))),
        element("label", {}, check, danger.check),
      ),
    );
  }
  dialog.append(element("div", { class: "dialog-buttons" }, cancel, confirm));
  document.body.append(dialog);
  return new Promise((resolve) => {
    cancel.addEventListener("click", () => dialog.close());
    confirm.addEventListener("click", () => dialog.close("confirmed"));
    // Auch die Escape-Taste schließt und zählt als Abbrechen.
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirmed");
    });
    dialog.showModal();
    cancel.focus();
  });
}
