import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { ITEMS } from "../items/ItemRegistry";
import { itemIcon } from "./ItemIcons";

export const escapeUI = (value: unknown): string =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export function materialRequirements(
  costs: readonly { itemId: string; quantity: number }[],
  available: (item: string) => number,
): string {
  return `<div class="material-requirements">${costs
    .map((c) => {
      const d = ITEMS[c.itemId],
        have = available(c.itemId);
      return `<div class="material-card ${have < c.quantity ? "missing" : "sufficient"}"><span>${itemIcon(d?.icon ?? "stone")}</span><div><small>${escapeUI(d?.name ?? c.itemId)}</small><strong>${have.toLocaleString("en-US")} <em>/ ${c.quantity}</em></strong></div></div>`;
    })
    .join("")}</div>`;
}

export { EquipmentPanel } from "./react/features/inventory/EquipmentView";

/** Keep keyboard focus in an open workspace while retaining the game's TAB shortcut. */
export function containWorkspaceFocus(
  root: HTMLElement,
  event: KeyboardEvent,
): void {
  if (
    event.code !== "Tab" ||
    !(event.target instanceof HTMLElement) ||
    !/^(INPUT|SELECT|BUTTON|SUMMARY)$/.test(event.target.tagName)
  )
    return;
  if (event.target instanceof HTMLButtonElement && !event.shiftKey) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const nodes = [
    ...root.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), select:not(:disabled), summary",
    ),
  ].filter((n) => n.getClientRects().length);
  const next =
    (nodes.indexOf(event.target) + (event.shiftKey ? -1 : 1) + nodes.length) %
    nodes.length;
  nodes[next]?.focus();
}
