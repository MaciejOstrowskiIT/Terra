/** Presentation only: the original panels, inventory addresses and handlers remain mounted. */
export function workspaceTabs(
  root: HTMLElement,
  host: HTMLElement,
  tabs: readonly (readonly [string, string])[],
  signal: AbortSignal,
): void {
  const nav = document.createElement("nav");
  nav.className = "mobile-workspace-tabs";
  nav.setAttribute("aria-label", "Workspace sections");
  root.dataset.mobileView = tabs[0][0];
  for (const [id, label] of tabs) {
    const button = document.createElement("button");
    button.textContent = label;
    button.setAttribute("aria-pressed", String(id === tabs[0][0]));
    button.addEventListener(
      "click",
      () => {
        root.dataset.mobileView = id;
        for (const child of nav.children)
          child.setAttribute("aria-pressed", String(child === button));
      },
      { signal },
    );
    nav.append(button);
  }
  const header = host.querySelector(":scope > .inventory-header");
  if (header) header.after(nav);
  else host.prepend(nav);
}
