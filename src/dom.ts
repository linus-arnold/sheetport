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

export interface Option {
  value: string;
  label: string;
}

export function select(label: string, options: Option[], onChange: (value: string) => void): Field {
  const node = element(
    "s-select",
    { label },
    ...options.map(({ value, label: text }) => element("s-option", { value }, text)),
  );
  node.addEventListener("change", () => onChange(node.value));
  return node;
}
