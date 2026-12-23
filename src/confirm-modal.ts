import { Modal, Setting, type App } from "obsidian";
import { t } from "./i18n";

/**
 * Asks before replacing something. Closing the dialog any other way means no.
 */
export function confirm(app: App, title: string, message: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = new Modal(app);
    let accepted = false;
    modal.titleEl.setText(title);
    modal.contentEl.createEl("p", { text: message });
    new Setting(modal.contentEl)
      .addButton((b) => b.setButtonText(t("modal.cancel")).onClick(() => modal.close()))
      .addButton((b) =>
        b
          .setButtonText(action)
          .setDestructive()
          .onClick(() => {
            accepted = true;
            modal.close();
          }),
      );
    modal.onClose = () => resolve(accepted);
    modal.open();
  });
}
