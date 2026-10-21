/** The central icon renderer used by inventory, hotbar, crafting and storage. */
import { itemArtwork } from './ItemArtwork';

/** Every icon has a colorful illustrated fallback; no more empty SVGs. */
export const itemIcon = (icon: string): string => itemArtwork(icon);
