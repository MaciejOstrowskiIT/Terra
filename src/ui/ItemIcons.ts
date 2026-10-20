const paths: Record<string, string> = {
  rod: '<path d="M6 32 27 3c5 10 5 18 2 28M9 27l5 4m11-24 4 2m0 22-3-1m-13-4c6-4 8 4 2 5Z"/>',
  fish: '<path d="M7 18c5-12 18-12 24 0-6 12-19 12-24 0Zm0 0L2 9v18Zm9-8 4-5 4 6m-8 15 4 4 4-5"/><circle cx="25" cy="16" r="1"/>',
  torch: '<path d="m15 32 2-19h5l-1 19ZM14 14C6 7 19 5 18 1c10 7 9 15-4 13Z"/>',
  crystal:
    '<path d="m9 29-4-13 6-9 6 7 6-12 8 10-6 18-10 3ZM11 7l4 26m8-31-2 28"/>',
  spear: '<path d="m6 32 20-24m-6 2 7-8 5 2-4 10-2-6Z"/>',
  sword: '<path d="m7 30 17-21 7-6-2 10-17 20M7 22l10 8M4 31l4 3"/>',
  bow: '<path d="M12 3c21 12 21 18 0 30l11-15ZM5 18h25m-5-4 5 4-5 4"/>',
  arrow: '<path d="M4 32 28 8m-7 0 11-5-4 11-1-6ZM5 24l7 1 1 7"/>',
  hood: '<path d="M6 30V16C6 0 30 0 30 16v14l-12 4Zm6-11c0-13 12-13 12 0l-6 9Z"/>',
  armor:
    '<path d="m13 4 5 4 5-4 10 7-6 9-3-2v15H12V18l-3 2-6-9Zm5 4v25M13 14h10m-10 8h10"/>',
  pants: '<path d="M9 4h18l3 28H20l-2-18-2 18H6ZM9 10h18"/>',

  meat: '<path d="M9 11c8-9 21-5 21 5s-8 17-15 12C3 29 2 18 9 11Z"/><ellipse cx="21" cy="15" rx="5" ry="4"/><path d="m7 24-4 6m4-1-3 3"/>',
  hide: '<path d="m9 4 9 4 9-4 4 8-6 6 5 10-7 5-5-6-5 6-7-5 5-10-6-6Z"/>',

  berries:
    '<circle cx="12" cy="22" r="6"/><circle cx="24" cy="22" r="6"/><circle cx="18" cy="12" r="6"/><path d="m18 6 5-4"/>',
  mushroom: '<path d="M4 19C4 2 32 2 32 19ZM14 19v12h8V19M10 13h2m11-2h2"/>',
  water:
    '<path d="M13 4h10v6l5 5v17H8V15l5-5ZM9 21c6-5 13 5 18 0M13 4V2h10v2"/>',
  bed: '<path d="M5 8h26v24H5ZM5 15h26M9 8V4h18v4M10 21h16m-16 6h16"/>',

  hands:
    '<path d="M8 14V8a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-5a2 2 0 0 1 4 0v8c0 6-4 10-9 10-4 0-6-3-8-6l-2-3a2 2 0 0 1 3-3l4 3"/>',
  axe: '<path d="m8 29 14-24m-8 5 8-5 8 8-9 6-5-3M6 25l6 3"/>',
  pickaxe: '<path d="m8 29 13-23M5 10c8-8 19-6 26 5l-12-5Z"/>',
  wood: '<path d="m6 24 16-15 7 5-16 15Z"/><ellipse cx="10" cy="26" rx="5" ry="3" transform="rotate(-43 10 26)"/><path d="m12 18 4 3m2-9 4 3"/>',
  stone:
    '<path d="m5 23 4-13 13-5 9 13-8 11-15-1Z"/><path d="m9 10 8 10 14-2M17 20l6 9M17 20l5-15"/>',
  fiber:
    '<path d="M18 31V5m0 20C5 24 5 14 5 14c9 0 13 7 13 11Zm0-9c0-10 12-12 12-12s0 11-12 12Zm0 13c0-10 13-11 13-11s-1 11-13 11Z"/>',
  club: '<path d="m8 31 11-18c-4-7 1-13 7-10s6 9 0 13L13 33Z"/><path d="m8 26 6 3m7-21 4 2"/>',
  campfire:
    '<path d="M18 3c5 7-1 8 5 12 6-2 6 8 0 11H12C2 23 9 14 12 12c-1 7 8 6 6-9Z"/><path d="m6 33 24-6M6 27l24 6"/>',
  box: '<path d="m4 12 14-7 14 7v17l-14 5-14-5Zm0 0 14 6 14-6M18 18v16M9 10l14 6m-1-8L9 15"/>',
  rope: '<path d="M22 31C6 32 4 21 8 12 11 4 25 3 28 12s-5 15-12 12-4-11 2-11c9 0 3 18 13 20M7 17l6 1m-3-9 4 4m7-6-1 5m8 3-6 2"/>',
};
export const itemIcon = (icon: string) =>
  `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[icon] ?? ""}</svg>`;
