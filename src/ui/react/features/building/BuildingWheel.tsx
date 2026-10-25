import { gameKeyCode } from "../../../../core/InputKey";
import { useEffect, useRef, useState } from "react";
import type { Piece } from "./BuildingWorkspace";
import {
  wheelPage,
  wheelPoint,
  wheelSector,
  WHEEL_PAGE_SIZE,
  wheelHit,
} from "./BuildingWheelGeometry";

export function BuildingWheel({
  pieces,
  selected,
  category,
  onCategory,
  onSelect,
  onClose,
  onExit,
}: {
  pieces: Piece[];
  selected: number;
  category: string;
  onCategory: (category: string) => void;
  onSelect: (index: number) => void;
  onClose: (escape?: boolean) => void;
  onExit: () => void;
}) {
  const filtered = pieces
    .map((piece, index) => ({ piece, index }))
    .filter(({ piece }) => category === "All" || piece.category === category);
  const [requestedPage, setPage] = useState(() =>
    Math.max(
      0,
      Math.floor(
        filtered.findIndex((p) => p.index === selected) / WHEEL_PAGE_SIZE,
      ),
    ),
  );
  const [hovered, setHovered] = useState(selected);
  const root = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    id: number;
    left: number;
    top: number;
    width: number;
  } | null>(null);
  const suppressClick = useRef(false);
  const page = wheelPage(filtered, requestedPage);
  const preview =
    page.items.find((p) => p.index === hovered) ??
    page.items.find((p) => p.index === selected) ??
    page.items[0];
  useEffect(() => {
    const target =
      root.current?.querySelector<SVGElement>('[data-current="true"]') ??
      root.current?.querySelector<SVGElement>("[data-sector]");
    target?.focus();
  }, [category, page.page]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const code = gameKeyCode(event);
      if (code !== "KeyB" && code !== "Escape" && code !== "Tab") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (code === "Tab") {
        const elements = Array.from(
          root.current?.querySelectorAll<HTMLElement | SVGElement>(
            "button:not(:disabled), [data-sector]",
          ) ?? [],
        );
        const index = elements.findIndex((el) => el === document.activeElement);
        elements[
          (index + (event.shiftKey ? -1 : 1) + elements.length) %
            elements.length
        ]?.focus();
      } else if (!event.repeat) onClose(code === "Escape");
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose]);
  return (
    <div
      className="build-wheel-backdrop"
      onClick={() => onClose()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onExit();
      }}
    >
      <div
        className="build-wheel-dialog"
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label="Choose building piece"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <span>TERRA / BUILD</span>
          <button
            type="button"
            aria-label="Close piece selection"
            onClick={() => onClose()}
          >
            ×
          </button>
        </header>
        <nav aria-label="Building categories">
          {["All", ...new Set(pieces.map((p) => p.category))].map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={category === name}
              onClick={() => {
                setPage(0);
                onCategory(name);
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div
          className="build-wheel-disc"
          onPointerDown={(event) => {
            if (event.pointerType === "mouse") {
              suppressClick.current = false;
              return;
            }
            if (gesture.current) return;
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            gesture.current = {
              id: event.pointerId,
              left: rect.left,
              top: rect.top,
              width: rect.width,
            };
            suppressClick.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            const slot = wheelHit(
              ((event.clientX - rect.left) * 520) / rect.width,
              ((event.clientY - rect.top) * 520) / rect.width,
              page.items.length,
            );
            if (slot !== null) setHovered(page.items[slot].index);
          }}
          onPointerMove={(event) => {
            const drag = gesture.current;
            if (!drag || drag.id !== event.pointerId) return;
            event.preventDefault();
            const slot = wheelHit(
              ((event.clientX - drag.left) * 520) / drag.width,
              ((event.clientY - drag.top) * 520) / drag.width,
              page.items.length,
            );
            if (slot !== null) setHovered(page.items[slot].index);
          }}
          onPointerUp={(event) => {
            const drag = gesture.current;
            if (!drag || drag.id !== event.pointerId) return;
            event.preventDefault();
            gesture.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
            const slot = wheelHit(
              ((event.clientX - drag.left) * 520) / drag.width,
              ((event.clientY - drag.top) * 520) / drag.width,
              page.items.length,
            );
            if (slot !== null) onSelect(page.items[slot].index);
          }}
          onPointerCancel={(event) => {
            if (gesture.current?.id === event.pointerId) gesture.current = null;
          }}
          onLostPointerCapture={(event) => {
            if (gesture.current?.id === event.pointerId) gesture.current = null;
          }}
          onClickCapture={(event) => {
            if (!suppressClick.current) return;
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <svg
            viewBox="0 0 520 520"
            className="build-wheel-ring"
            aria-label="Building pieces"
          >
            {page.items.map(({ piece, index }, slot) => {
              const [x, y] = wheelPoint(
                203,
                (slot * Math.PI * 2) / Math.max(1, page.items.length),
              );
              return (
                <g
                  key={piece.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Build ${piece.name}`}
                  aria-pressed={selected === index}
                  data-sector={slot}
                  data-current={selected === index}
                  className={preview?.index === index ? "highlighted" : ""}
                  onPointerEnter={() => setHovered(index)}
                  onFocus={() => setHovered(index)}
                  onClick={() => onSelect(index)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(index);
                    } else if (
                      [
                        "ArrowLeft",
                        "ArrowRight",
                        "ArrowUp",
                        "ArrowDown",
                      ].includes(event.key)
                    ) {
                      event.preventDefault();
                      const next =
                        (slot +
                          (["ArrowLeft", "ArrowUp"].includes(event.key)
                            ? -1
                            : 1) +
                          page.items.length) %
                        page.items.length;
                      root.current
                        ?.querySelector<SVGElement>(`[data-sector="${next}"]`)
                        ?.focus();
                    }
                  }}
                >
                  <path d={wheelSector(slot, page.items.length)} />
                  <svg
                    x={x - 20}
                    y={y - 20}
                    width="40"
                    height="40"
                    viewBox="0 0 36 36"
                    dangerouslySetInnerHTML={{ __html: piece.art }}
                  />
                </g>
              );
            })}
          </svg>
          <div className="build-wheel-center" aria-live="polite">
            {preview ? (
              <>
                <span
                  className="build-wheel-art"
                  dangerouslySetInnerHTML={{ __html: preview.piece.art }}
                />
                <small>{preview.piece.category}</small>
                <h2>{preview.piece.name}</h2>
                <p>{preview.piece.description}</p>
                <strong>{preview.piece.cost || "Placeable"}</strong>
                <span>Slide to preview · release to select</span>
              </>
            ) : (
              <p>No building pieces in this category.</p>
            )}
          </div>
        </div>
        <footer>
          <button
            type="button"
            disabled={page.page === 0}
            onClick={() => setPage(page.page - 1)}
          >
            ← Previous
          </button>
          <span>
            {page.page + 1} / {page.pages}
          </span>
          <button
            type="button"
            disabled={page.page + 1 === page.pages}
            onClick={() => setPage(page.page + 1)}
          >
            Next →
          </button>
        </footer>
        <p className="build-wheel-help">
          B / Esc closes · Arrows + Enter selects
        </p>
        <button type="button" className="build-wheel-exit" onClick={onExit}>
          Exit building mode
        </button>
      </div>
    </div>
  );
}
