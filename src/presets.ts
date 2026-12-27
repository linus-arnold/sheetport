import { button, confirmDialog, element, promptDialog, selectField, toast } from "./dom";
import { t } from "./i18n";
import { type ExportChoice, deletePreset, loadPresets, savePreset } from "./storage";

/** Auswahl, Speichern und Löschen von Vorlagen */
export class PresetBar {
  readonly node = element("div", { class: "presets" });
  /** Wird beim Speichern vorgeschlagen, auch wenn die Vorlage inzwischen geändert ist. */
  private lastName: string;

  constructor(
    private readonly shopId: string,
    private readonly choice: ExportChoice,
    private readonly onApply: (choice: ExportChoice) => void,
    private readonly onSaved: () => void,
  ) {
    this.lastName = choice.preset ?? "";
    this.render();
  }

  render(): void {
    const presets = loadPresets(this.shopId);
    const current = presets.some(({ name }) => name === this.choice.preset)
      ? this.choice.preset!
      : "";
    const select = selectField(
      t().presets.title,
      [
        { value: "", label: presets.length ? t().presets.choose : t().presets.none },
        ...presets.map(({ name }) => ({ value: name, label: name })),
      ],
      current,
      (name) => {
        const preset = presets.find((entry) => entry.name === name);
        if (preset) this.onApply({ ...preset.choice, preset: name });
      },
    );
    select.disabled = !presets.length;
    this.node.replaceChildren(
      select,
      button(t().presets.save, () => void this.save()),
      ...(current ? [button(t().presets.delete, () => void this.delete(current))] : []),
    );
  }

  private async save(): Promise<void> {
    const names = loadPresets(this.shopId).map(({ name }) => name);
    const name = await promptDialog(
      t().presets.saveTitle,
      t().presets.name,
      this.lastName,
      { cancel: t().import.cancel, confirm: t().presets.saveShort },
      (text) => (names.includes(text) ? t().presets.replaces : ""),
    );
    if (!name) return;
    if (!savePreset(this.shopId, { name, choice: this.choice })) {
      toast(t().presets.blocked);
      return;
    }
    this.lastName = name;
    this.choice.preset = name;
    this.onSaved();
    this.render();
    toast(t().presets.saved(name));
  }

  private async delete(name: string): Promise<void> {
    const confirmed = await confirmDialog(t().presets.deleteTitle(name), t().presets.deleteText, {
      cancel: t().import.cancel,
      confirm: t().presets.delete,
    });
    if (!confirmed) return;
    deletePreset(this.shopId, name);
    delete this.choice.preset;
    this.lastName = "";
    this.onSaved();
    this.render();
  }
}
