import { itemMaximum } from '../crafting/EquipmentStats';
import type { InventorySlot } from '../items/ItemInstance';
import { ITEMS } from '../items/ItemRegistry';
import { itemIcon } from './ItemIcons';

/** Visual-only shared slot rendering; InventoryService owns the game state. */
export interface InventorySlotAppearance {
  item: InventorySlot;
  keyLabel?: string;
  ariaLabel: string;
  locked?: boolean;
  selected?: boolean;
  equipped?: boolean;
  stationZone?: 'input' | 'fuel' | 'output';
}

export function createInventorySlot(): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = 'inventory-slot';
  button.type = 'button';
  button.draggable = false;
  button.innerHTML = '<span class="inventory-slot-key"></span><span class="inventory-item-icon"></span><span class="inventory-item-quantity"></span><span class="inventory-item-durability"></span><span class="slot-reserved">RESERVED</span>';
  return button;
}

export function renderInventorySlot(button: HTMLButtonElement, view: InventorySlotAppearance): void {
  const item = view.item;
  const definition = item ? ITEMS[item.itemId] : undefined;
  const maxDurability = item && definition?.durability ? itemMaximum(item) : 0;
  const durability = maxDurability > 0 ? Math.min(100, Math.max(0, ((item?.durability ?? 0) / maxDurability) * 100)) : 0;

  button.draggable = false;
  button.setAttribute('aria-label', view.ariaLabel);
  button.title = definition ? definition.name : 'Empty slot';
  button.classList.toggle('occupied', Boolean(item));
  button.classList.toggle('reserved', Boolean(view.locked));
  button.classList.toggle('selected', Boolean(view.selected));
  button.classList.toggle('equipped', Boolean(view.equipped));

  if (definition) button.dataset.itemCategory = definition.category;
  else delete button.dataset.itemCategory;
  if (view.stationZone) button.dataset.stationZone = view.stationZone;
  else delete button.dataset.stationZone;

  const key = button.querySelector<HTMLElement>('.inventory-slot-key')!;
  key.textContent = view.keyLabel ?? '';
  const icon = button.querySelector<HTMLElement>('.inventory-item-icon')!;
  // Icon markup is a static, trusted in-project SVG, not item data or user input.
  icon.innerHTML = definition ? itemIcon(definition.icon) : '';
  const quantity = button.querySelector<HTMLElement>('.inventory-item-quantity')!;
  quantity.textContent = item && definition && definition.maxStack > 1 ? item.quantity.toLocaleString('en-US') : '';

  const bar = button.querySelector<HTMLElement>('.inventory-item-durability')!;
  bar.hidden = maxDurability <= 0;
  bar.style.setProperty('--durability', `${durability}%`);
  bar.classList.toggle('low', maxDurability > 0 && durability <= 25);
  bar.classList.toggle('medium', maxDurability > 0 && durability > 25 && durability <= 55);
}
