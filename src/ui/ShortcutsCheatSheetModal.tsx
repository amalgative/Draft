import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { StringKey } from "../i18n/catalog";
import { useModalFocus } from "./common/modalFocus";

interface ShortcutItem {
  readonly keys: string;
  readonly labelKey: StringKey;
}

interface ShortcutGroup {
  readonly id: string;
  readonly headingKey: StringKey;
  readonly items: readonly ShortcutItem[];
}

export function isMacPlatform(nav?: { platform?: string; userAgent?: string }): boolean {
  const n = nav ?? (typeof navigator !== "undefined" ? navigator : undefined);
  if (!n) return false;
  return /mac|iphone|ipad|ipod/i.test(`${n.platform ?? ""} ${n.userAgent ?? ""}`);
}

export function buildShortcutGroups(isMac: boolean): readonly ShortcutGroup[] {
  const mod = isMac ? "⌘" : "Ctrl";
  const alt = isMac ? "⌥" : "Alt";
  const shift = isMac ? "⇧" : "Shift";
  return [
    {
      id: "nav3d",
      headingKey: "shortcuts.group.nav3d",
      items: [
        { keys: isMac ? "2-finger swipe" : "2-finger swipe", labelKey: "shortcuts.item.orbit3d" },
        { keys: `${shift} + swipe`, labelKey: "shortcuts.item.pan3d" },
        { keys: "Pinch / Wheel", labelKey: "shortcuts.item.zoom3d" },
        { keys: `${alt} + Drag`, labelKey: "shortcuts.item.altDrag3d" },
        { keys: "Right-drag", labelKey: "shortcuts.item.rightDragOrbit" },
        { keys: "WASD / Q / E", labelKey: "shortcuts.item.walkthrough" },
      ],
    },
    {
      id: "draft2d",
      headingKey: "shortcuts.group.draft2d",
      items: [
        { keys: "L / PL / C", labelKey: "shortcuts.item.drawBasic" },
        { keys: "M / CO", labelKey: "shortcuts.item.modifyBasic" },
        { keys: "F3", labelKey: "shortcuts.item.osnap" },
        { keys: "F8", labelKey: "shortcuts.item.ortho" },
        { keys: "F10", labelKey: "shortcuts.item.polar" },
        { keys: "2-finger / Pinch", labelKey: "shortcuts.item.panZoom2d" },
      ],
    },
    {
      id: "render",
      headingKey: "shortcuts.group.render",
      items: [
        { keys: "Path Trace", labelKey: "shortcuts.item.pathTrace" },
        { keys: "Pick Focus", labelKey: "shortcuts.item.pickFocus" },
        { keys: "Place Light", labelKey: "shortcuts.item.placeLight" },
        { keys: "RTBENCH", labelKey: "shortcuts.item.rtBench" },
        { keys: "Bookmarks ZIP", labelKey: "shortcuts.item.batchExport" },
      ],
    },
    {
      id: "bim",
      headingKey: "shortcuts.group.bim",
      items: [
        { keys: "WA / DR / WN / RM", labelKey: "shortcuts.item.bimElements" },
        { keys: "Sheets", labelKey: "shortcuts.item.sheetsView" },
        { keys: "Rendered View", labelKey: "shortcuts.item.renderedViewport" },
        { keys: "Publish PDF", labelKey: "shortcuts.item.publishPdf" },
      ],
    },
    {
      id: "general",
      headingKey: "shortcuts.group.general",
      items: [
        { keys: [mod + "+N", mod + "+O"].join(" / "), labelKey: "shortcuts.item.newOpen" },
        { keys: mod + "+S", labelKey: "shortcuts.item.save" },
        { keys: [mod + "+Z", mod + "+" + shift + "+Z"].join(" / "), labelKey: "shortcuts.item.undoRedo" },
        { keys: "?", labelKey: "shortcuts.item.openCheatSheet" },
      ],
    },
  ];
}

export function ShortcutsCheatSheetModal({
  open,
  onClose,
  platformOverride,
}: {
  open: boolean;
  onClose: () => void;
  platformOverride?: boolean;
}) {
  useLanguage();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const mac = platformOverride ?? isMacPlatform();
  const groups = useMemo(() => buildShortcutGroups(mac), [mac]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const filteredGroups = groups
    .map((g) => ({
      ...g,
      items: q
        ? g.items.filter(
            (it) =>
              it.keys.toLowerCase().includes(q) ||
              t(it.labelKey).toLowerCase().includes(q) ||
              t(g.headingKey).toLowerCase().includes(q),
          )
        : g.items,
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div
      data-testid="shortcuts-cheatsheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.55)",
        padding: 16,
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("shortcuts.title")}
        data-testid="shortcuts-cheatsheet-modal"
        style={{
          width: "min(760px, 94vw)",
          maxHeight: "min(640px, 86vh)",
          display: "flex",
          flexDirection: "column",
          borderRadius: 8,
          border: "1px solid var(--border-strong, var(--border))",
          background: "var(--bg-panel)",
          color: "var(--text)",
          boxShadow: "0 18px 48px rgba(0, 0, 0, 0.4)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 14px",
            borderBottom: "1px solid var(--border)",
            background: "var(--bg-elev)",
          }}
        >
          <strong style={{ fontSize: 13.5, flex: 1 }}>{t("shortcuts.title")}</strong>
          <input
            ref={inputRef}
            type="search"
            data-testid="shortcuts-cheatsheet-search"
            placeholder={t("shortcuts.searchPlaceholder")}
            aria-label={t("shortcuts.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{
              width: 220,
              padding: "4px 8px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg)",
              color: "var(--text)",
              fontSize: 11.5,
            }}
          />
          <button
            type="button"
            data-testid="shortcuts-cheatsheet-close"
            aria-label={t("shortcuts.close")}
            onClick={onClose}
            style={{
              padding: "2px 8px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "transparent",
              color: "var(--text)",
              cursor: "pointer",
              fontSize: 14,
            }}
          >
            ×
          </button>
        </div>
        <div
          style={{
            padding: 14,
            overflowY: "auto",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 12,
          }}
        >
          {filteredGroups.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              {t("shortcuts.noResults")}
            </div>
          ) : (
            filteredGroups.map((group) => (
              <section
                key={group.id}
                style={{
                  border: "1px solid var(--border)",
                  borderRadius: 6,
                  padding: "8px 10px",
                  background: "var(--bg)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <h3
                  style={{
                    margin: 0,
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                    color: "var(--text-dim)",
                  }}
                >
                  {t(group.headingKey)}
                </h3>
                {group.items.map((item) => (
                  <div
                    key={item.labelKey}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      fontSize: 11.5,
                    }}
                  >
                    <span>{t(item.labelKey)}</span>
                    <kbd
                      style={{
                        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                        fontSize: 10.5,
                        padding: "2px 6px",
                        borderRadius: 4,
                        border: "1px solid var(--border)",
                        background: "var(--bg-elev)",
                        color: "var(--text)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
