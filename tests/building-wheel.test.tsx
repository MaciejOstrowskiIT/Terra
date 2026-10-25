import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BuildingWheel } from "../src/ui/react/features/building/BuildingWheel";
import {
  wheelPage,
  wheelPoint,
  wheelSector,
  wheelHit,
} from "../src/ui/react/features/building/BuildingWheelGeometry";
import { BuildingController } from "../src/building/BuildingController";

describe("building wheel", () => {
  it("maps sliding finger positions to the same sector centers as the visible SVG", () => {
    for (let count = 1; count <= 12; count++)
      for (let slot = 0; slot < count; slot++) {
        const [x, y] = wheelPoint(203, (slot * Math.PI * 2) / count);
        expect(wheelHit(x, y, count)).toBe(slot);
      }
    expect(wheelHit(260, 260, 12)).toBeNull();
    expect(wheelHit(0, 0, 12)).toBeNull();
    expect(wheelHit(260, 57, 0)).toBeNull();
  });
  const pieces = Array.from({ length: 29 }, (_, i) => ({
    id: `piece-${i}`,
    name: `Piece ${i}`,
    label: `${i}`,
    category: i % 2 ? "Floors" : "Structures",
    art: '<svg viewBox="0 0 36 36"><path d="M0 0h20"/></svg>',
    cost: "15 Wood",
  }));
  it("bounds pages and exposes every registry entry exactly once", () => {
    const pages = [0, 1, 2].map((page) => wheelPage(pieces, page));
    expect(pages.map((p) => p.items.length)).toEqual([12, 12, 5]);
    expect(pages.flatMap((p) => p.items).map((p) => p.id)).toEqual(
      pieces.map((p) => p.id),
    );
    expect(wheelPage(pieces, 99).page).toBe(2);
    expect(wheelPage([], 0)).toEqual({ page: 0, pages: 1, items: [] });
  });
  it("creates finite annular segments with a shared center at all page sizes", () => {
    expect(wheelPoint(203, 0)).toEqual([260, 57]);
    for (let count = 1; count <= 12; count++) {
      const paths = Array.from({ length: count }, (_, i) =>
        wheelSector(i, count),
      );
      expect(new Set(paths).size).toBe(count);
      for (const path of paths) {
        expect(path).not.toMatch(/NaN|Infinity/);
        expect(path).toMatch(/A246,246/);
        expect(path).toMatch(/A160,160/);
        expect(path.endsWith("Z")).toBe(true);
      }
    }
  });
  it("opens the selected page with named keyboard-selectable sectors", () => {
    const html = renderToStaticMarkup(
      <BuildingWheel
        pieces={pieces}
        selected={28}
        category="All"
        onCategory={() => {}}
        onSelect={() => {}}
        onClose={() => {}}
        onExit={() => {}}
      />,
    );
    expect(html.match(/data-sector=/g)).toHaveLength(5);
    expect(html).toContain('aria-label="Build Piece 28"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("15 Wood");
  });
  it("preserves original registry indices when filtering categories", () => {
    const html = renderToStaticMarkup(
      <BuildingWheel
        pieces={pieces}
        selected={27}
        category="Floors"
        onCategory={() => {}}
        onSelect={() => {}}
        onClose={() => {}}
        onExit={() => {}}
      />,
    );
    expect(html).toContain('aria-label="Build Piece 27"');
    expect(html).not.toContain('aria-label="Build Piece 28"');
  });
});

function fixture() {
  const input = {
    release: vi.fn(),
    suspended: false,
    externalOverlay: false,
    clear: vi.fn(),
    resumeAfterOverlay: vi.fn(),
  };
  const hud = {
    menuOpen: false,
    confirmationOpen: false,
    update: vi.fn(),
    show: vi.fn(),
    setMenu: vi.fn((open: boolean) => {
      hud.menuOpen = open;
    }),
  };
  const controller = Object.assign(
    Object.create(BuildingController.prototype) as object,
    {
      active: true,
      index: 0,
      input,
      hud,
      player: { stopMovement: vi.fn() },
      world: { renderer: { hideGhost: vi.fn() } },
      snapMarkers: { visible: true },
      status: { ok: false },
      service: { revision: -1 },
      debugRevision: -1,
    },
  );
  return {
    controller: controller as unknown as BuildingController,
    input,
    hud,
  };
}
describe("building wheel input ownership", () => {
  it.each([false, true])(
    "right-click exit ends placement and restores input (wheel %s)",
    (open) => {
      const { controller, input, hud } = fixture();
      if (open) controller.setMenu(true);
      controller.close();
      expect(
        controller.active ||
          hud.menuOpen ||
          input.suspended ||
          input.externalOverlay,
      ).toBe(false);
      expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
      expect(hud.show).toHaveBeenCalledWith(false);
      controller.close();
      expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
    },
  );
  it("suspends movement and hides placement while selecting", () => {
    const { controller, input, hud } = fixture();
    controller.setMenu(true);
    expect(input.release).toHaveBeenCalledOnce();
    expect(input.suspended && input.externalOverlay && hud.menuOpen).toBe(true);
    controller.update(0, 0);
    // No placement or input consumption can occur while the wheel owns input.
    expect(hud.update).toHaveBeenCalledOnce();
  });
  it("clears pending selection clicks before restoring gameplay", () => {
    const { controller, input } = fixture();
    controller.setMenu(true);
    controller.setMenu(false);
    expect(input.suspended || input.externalOverlay).toBe(false);
    expect(input.clear).toHaveBeenCalledOnce();
    expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
    controller.setMenu(false);
    expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
  });
  it("Escape closes the wheel first, retaining placement mode", () => {
    const { controller, hud } = fixture();
    controller.setMenu(true);
    expect(controller.escape()).toBe(true);
    expect(hud.menuOpen).toBe(false);
    expect(controller.active).toBe(true);
  });
  it("exiting for another workspace releases ownership without relocking the pointer", () => {
    const { controller, input, hud } = fixture();
    controller.setMenu(true);
    controller.exit();
    expect(
      controller.active ||
        hud.menuOpen ||
        input.suspended ||
        input.externalOverlay,
    ).toBe(false);
    expect(input.resumeAfterOverlay).not.toHaveBeenCalled();
    expect(hud.show).toHaveBeenCalledWith(false);
  });
});
