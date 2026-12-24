/**
 * Floating top toolbar banner displayed inside a `BEDIT` / parametric component edit tab.
 *
 * Mirrors `BimFamilyEditBanner` ergonomics with a live Block/Component badge, definition name,
 * host reference count, 2D Canvas / Node Graph mode pills, `+ Parameter`, Discard, and Save & Close.
 */

import { useEffect, useState } from "react";
import { t, tPlural } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";
import { discardBlockEdit } from "../commands/block/blockEditCommands";
import { blockEditFor, subscribeBlockEdits } from "../commands/block/blockEditSession";
import { bus } from "../ipc/bus";

export function BlockEditBanner({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  useLanguage();
  const [, bump] = useState(0);

  useEffect(() => {
    const u1 = subscribeBlockEdits(() => bump((n) => n + 1));
    const u2 = drawing.subscribe(() => bump((n) => n + 1));
    const host = blockEditFor(drawing.id)?.host;
    const u3 = host && host !== drawing ? host.subscribe(() => bump((n) => n + 1)) : () => {};
    return () => {
      u1();
      u2();
      u3();
    };
  }, [drawing]);

  const link = blockEditFor(drawing.id);
  if (!link) return null;

  const hostDef = link.host.block(link.blockId);
  const isComponent =
    drawing.nodeGraph().nodes.length > 0 ||
    Boolean(hostDef?.graph || (hostDef?.params && Object.keys(hostDef.params).length > 0));
  const refCount = link.host.blockUsage().get(link.blockId) ?? 0;
  const refCountLabel =
    refCount === 0 ? t("blocks.use.unused") : tPlural("blocks.use.refs", refCount);

  return (
    <div
      data-testid="block-edit-banner"
      style={{
        position: "fixed",
        bottom: 108,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 855,
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6,
        padding: "5px 8px",
        borderRadius: 6,
        border: "1px solid var(--accent)",
        background: "var(--bg-panel)",
        boxShadow: "0 4px 16px rgba(0,0,0,0.28)",
        fontSize: 11,
        maxWidth: "96vw",
      }}
    >
      <span
        data-testid="block-edit-badge"
        style={{ fontWeight: 700, color: "var(--accent)", whiteSpace: "nowrap" }}
      >
        {isComponent ? t("blockEdit.banner.componentBadge") : t("blockEdit.banner.blockBadge")}
      </span>

      <strong style={{ color: "var(--text)", whiteSpace: "nowrap" }}>{link.blockName}</strong>

      <span
        data-testid="block-edit-ref-count"
        style={{
          padding: "1px 6px",
          borderRadius: 10,
          border: "1px solid var(--border)",
          background: "var(--bg)",
          color: "var(--text-dim)",
          fontSize: 10.5,
          whiteSpace: "nowrap",
        }}
      >
        {refCountLabel}
      </span>

      <div style={{ display: "inline-flex", gap: 2 }}>
        <button
          type="button"
          data-testid="block-edit-mode-2d"
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "2d" })}
          style={pillBtn}
        >
          {t("blockEdit.banner.mode2d")}
        </button>
        <button
          type="button"
          data-testid="block-edit-mode-graph"
          onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "graph" })}
          style={pillBtn}
        >
          {t("blockEdit.banner.modeGraph")}
        </button>
      </div>

      {isComponent && (
        <button
          type="button"
          data-testid="block-edit-add-param"
          onClick={() => {
            const cmd = registry.get("block.compparam");
            if (cmd) void session.run(cmd).catch(() => {});
          }}
          style={pillBtn}
        >
          {t("blockEdit.banner.addParam")}
        </button>
      )}

      <button
        type="button"
        data-testid="block-edit-split-3d"
        onClick={() => bus.emit("pane:split3d", { documentId: drawing.id, action: "toggle" })}
        style={pillBtn}
      >
        {t("blockEdit.banner.split3d")}
      </button>

      <button
        type="button"
        data-testid="block-edit-discard"
        onClick={() => discardBlockEdit(drawing.id)}
        style={{
          ...pillBtn,
          color: "var(--danger, #e06c75)",
        }}
      >
        {t("blockEdit.banner.discard")}
      </button>

      <button
        type="button"
        data-testid="block-edit-save"
        onClick={() => {
          const cmd = registry.get("block.close");
          if (cmd) void session.run(cmd).catch(() => {});
        }}
        style={{
          padding: "3px 10px",
          borderRadius: 4,
          border: "none",
          background: "var(--accent)",
          color: "#fff",
          fontWeight: 600,
          fontSize: 11,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        {t("blockEdit.banner.saveClose")}
      </button>
    </div>
  );
}

const pillBtn: React.CSSProperties = {
  padding: "3px 7px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
};
