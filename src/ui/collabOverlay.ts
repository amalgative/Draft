import { worldToScreen, type CameraState } from "../engine/viewport/camera";
import { entityBounds } from "../engine/scene/entity";
import type { Drawing } from "../engine/scene/drawing";
import type { PeerMember } from "../net/presenceState";

/**
 * Paint remote collaborators' 2D cursors, name badges, and selected-object
 * highlight frames onto the interaction overlay layer.
 */
export function paintPeerPresence(
  ctx: CanvasRenderingContext2D,
  cam: CameraState,
  drawing: Drawing,
  peers: readonly PeerMember[],
): void {
  if (peers.length === 0) return;

  for (const peer of peers) {
    const color = peer.presence.color;
    const sel = peer.presence.selection;
    if (sel && sel.length > 0) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      for (const id of sel) {
        const entity = drawing.get(id);
        if (!entity) continue;
        const box = entityBounds(entity);
        if (!Number.isFinite(box.minX) || !Number.isFinite(box.minY) || !Number.isFinite(box.maxX) || !Number.isFinite(box.maxY)) continue;
        const tl = worldToScreen(cam, box.minX, box.maxY);
        const br = worldToScreen(cam, box.maxX, box.minY);
        const x = Math.min(tl.x, br.x) - 3;
        const y = Math.min(tl.y, br.y) - 3;
        const w = Math.max(8, Math.abs(br.x - tl.x) + 6);
        const h = Math.max(8, Math.abs(br.y - tl.y) + 6);
        ctx.strokeRect(x, y, w, h);
      }
      ctx.restore();
    }

    const cursor = peer.presence.cursor;
    if (!cursor) continue;
    const pt = worldToScreen(cam, cursor.x, cursor.y);
    ctx.save();
    ctx.translate(pt.x, pt.y);

    // Cursor pointer chevron
    ctx.fillStyle = color;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(11, 5);
    ctx.lineTo(6, 7);
    ctx.lineTo(4, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Name pill beside pointer
    ctx.font = "11px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(peer.presence.name).width;
    const bx = 12;
    const by = 8;
    ctx.fillStyle = color;
    ctx.fillRect(bx, by, tw + 10, 16);
    ctx.fillStyle = "#111827";
    ctx.fillText(peer.presence.name, bx + 5, by + 8);
    ctx.restore();
  }
}
