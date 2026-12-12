#!/usr/bin/env node
/**
 * Amalgative Draft's MCP server (plan.md Phase 6).
 *
 * ⚠⚠ **A SEPARATE PROCESS, AND DRAFT DIALS OUT TO IT.** A webview cannot host a
 * server; it can open a socket. So this owns both ends — an MCP server on stdio
 * for the AI client, and a WebSocket server on loopback that Draft connects to —
 * and the app is the CLIENT of its own bridge. That inversion is the whole
 * design and it is why this is not bundled into the app.
 *
 *     AI client  <--stdio(MCP)-->  this  <--ws(127.0.0.1)-->  Draft
 *
 * ⚠ **The tool list is NOT written here.** Draft sends its manifest when it
 * connects and this republishes it. A list restated in this file would be a
 * second place holding one fact, and it would be wrong the first time a verb was
 * added on the other side — which is the failure this repo has spent a day
 * removing from prose.
 *
 * Usage:
 *   node mcp-server/server.mjs [--port 4517]
 *
 * Then in Draft: MCPBRIDGE, and enter ws://127.0.0.1:4517
 */
import { WebSocketServer } from "ws";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

const argv = process.argv.slice(2);
const portArg = argv.indexOf("--port");
const PORT = portArg >= 0 ? Number(argv[portArg + 1]) : Number(process.env.DRAFT_BRIDGE_PORT || 4517);

/**
 * ⚠⚠ **LOOPBACK ONLY, and it is a bind rather than a check.** `MCPBRIDGE`
 * refuses a non-loopback endpoint on Draft's side; this refuses to LISTEN
 * anywhere else. Two ends of one rule, and the bind is the half that cannot be
 * talked out of it — a validation can be bypassed by a caller, a socket bound to
 * 127.0.0.1 cannot be reached from another machine at all.
 *
 * ⚠ This is not an authentication boundary and `src/bridge/connection.ts` says
 * so at length: every process on this machine can reach a loopback port. What it
 * buys is that nothing OFF the machine can.
 */
const HOST = "127.0.0.1";

/** How long a dispatch may wait before the client is told, rather than hanging. */
const REPLY_TIMEOUT_MS = 30_000;

/**
 * ⚠ stdout is the MCP TRANSPORT. Anything written there that is not a protocol
 * frame corrupts the stream, and the failure looks like the client being broken.
 * Every human-readable line in this file goes to stderr.
 */
const log = (...parts) => process.stderr.write(`${parts.join(" ")}\n`);

/** The live Draft connection, its published tools, and the calls in flight. */
let draft = null;
let tools = [];
const pending = new Map();
let nextId = 0;

const wss = new WebSocketServer({ host: HOST, port: PORT });

wss.on("connection", (socket, req) => {
  // ⚠ A second Draft REPLACES the first rather than being refused. Two windows
  // pointed at one endpoint is a drafter's mistake, not an attack, and the
  // useful behaviour is that the most recent one works — a refusal would leave
  // them with a bridge that had silently attached to the other window.
  if (draft && draft.readyState === draft.OPEN) {
    log("[bridge] a second Draft connected; releasing the first");
    failPending("Draft reconnected before this call was answered.");
    draft.close();
  }
  draft = socket;
  log(`[bridge] Draft connected from ${req.socket.remoteAddress}`);

  socket.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      // ⚠ Never throw on a frame. `JSON.parse("null")` SUCCEEDS, so the guard
      // below is the one that matters, not this catch — the app's own
      // `handleFrame` carries the same note and the same reason.
      log("[bridge] ignoring an unparseable frame");
      return;
    }
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return;

    if (msg.t === "manifest" && Array.isArray(msg.tools)) {
      tools = msg.tools;
      log(`[bridge] Draft published ${tools.length} tools`);
      // The client asked for a list before Draft was there; tell it to ask again.
      void mcp.sendToolListChanged?.();
      return;
    }
    if (msg.t === "result" && typeof msg.id === "string") {
      const waiting = pending.get(msg.id);
      if (!waiting) return; // a reply to a call that already timed out
      pending.delete(msg.id);
      waiting.resolve(msg);
    }
  });

  const drop = () => {
    if (draft === socket) {
      draft = null;
      tools = [];
      log("[bridge] Draft disconnected");
      // ⚠ Every call in flight is FAILED, not left hanging. A tool call that
      // never returns is indistinguishable to a client from one still working,
      // and it will wait forever on a drawing that has closed.
      failPending("Draft disconnected before this call was answered.");
      void mcp.sendToolListChanged?.();
    }
  };
  socket.on("close", drop);
  socket.on("error", drop);
});

wss.on("listening", () => log(`[bridge] listening on ws://${HOST}:${PORT} — waiting for Draft`));
wss.on("error", (e) => {
  log(`[bridge] cannot listen on ${HOST}:${PORT}: ${e.message}`);
  process.exit(1);
});

function failPending(reason) {
  for (const [, waiting] of pending) waiting.resolve({ ok: false, error: { code: "disconnected", detail: reason } });
  pending.clear();
}

/** Send one dispatch and wait for its result. Never rejects. */
function callDraft(name, params) {
  if (!draft || draft.readyState !== draft.OPEN) {
    return Promise.resolve({
      ok: false,
      error: { code: "disconnected", detail: "No Draft is connected to this bridge." },
    });
  }
  const id = `c${nextId++}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve({
        ok: false,
        error: { code: "timeout", detail: `Draft did not answer within ${REPLY_TIMEOUT_MS / 1000}s.` },
      });
    }, REPLY_TIMEOUT_MS);
    pending.set(id, {
      resolve: (msg) => {
        clearTimeout(timer);
        resolve(msg);
      },
    });
    draft.send(JSON.stringify({ t: "dispatch", id, name, ...(params === undefined ? {} : { params }) }));
  });
}

const mcp = new Server(
  { name: "amalgative-draft", version: "0.1.0" },
  { capabilities: { tools: { listChanged: true } } },
);

/**
 * ⚠⚠ **An empty list when Draft is not connected, never an invented one.** A
 * cached manifest would let a client call a verb this bridge cannot deliver, and
 * the refusal would arrive as a failed tool call rather than as "nothing is
 * connected". Empty is the honest answer and `listChanged` is how it stops being
 * empty.
 */
mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: tools.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema ?? { type: "object", properties: {} },
  })),
}));

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  const result = await callDraft(req.params.name, req.params.arguments);
  /**
   * ⚠ A refusal is a RESULT with `isError`, not a thrown protocol error. Draft's
   * refusals are answers — "that command is not available while another is
   * running" is information the model should act on, and a transport-level
   * error would read as the bridge being broken instead.
   */
  if (result && result.ok === false) {
    return {
      isError: true,
      content: [{ type: "text", text: JSON.stringify(result.error) }],
    };
  }
  return { content: [{ type: "text", text: JSON.stringify(result?.value ?? null) }] };
});

await mcp.connect(new StdioServerTransport());
log("[bridge] MCP server ready on stdio");
