/**
 * Pure-TS BCF 3.0 topic & 3D perspective camera viewpoint export, import, and
 * Amalgative Server sync (BIM 3.0 Phase D).
 */

import { failureText } from "../../failureText";
import type { BimClash } from "../element/clash";
import type { Issue } from "../element/issue";

export interface Bcf3Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Bcf3Viewpoint {
  readonly guid: string;
  readonly perspective_camera: {
    readonly camera_view_point: Bcf3Vec3;
    readonly camera_direction: Bcf3Vec3;
    readonly camera_up_vector: Bcf3Vec3;
    readonly field_of_view: number;
  };
  readonly components: {
    readonly selection: { readonly ifc_guid: string }[];
  };
}

export interface Bcf3Topic {
  readonly guid: string;
  readonly topic_type: "Clash" | "Issue";
  readonly topic_status: "Open" | "Resolved";
  readonly title: string;
  readonly description: string;
  readonly priority: "Critical" | "Normal";
  readonly creation_date: string;
  readonly viewpoints: Bcf3Viewpoint[];
}

function makeCamera(target: Bcf3Vec3, guids: readonly string[], vpGuid: string): Bcf3Viewpoint {
  const ox = 2500;
  const oy = -2500;
  const oz = 1800;
  const len = Math.hypot(ox, oy, oz) || 1;
  return {
    guid: vpGuid,
    perspective_camera: {
      camera_view_point: { x: target.x + ox, y: target.y + oy, z: target.z + oz },
      camera_direction: { x: -ox / len, y: -oy / len, z: -oz / len },
      camera_up_vector: { x: 0, y: 0, z: 1 },
      field_of_view: 60,
    },
    components: {
      selection: guids.map((ifc_guid) => ({ ifc_guid })),
    },
  };
}

export function exportBimClashesToBcf3(
  clashes: readonly BimClash[],
  issues: readonly Issue[],
  projectName = "Amalgative",
): string {
  const now = new Date().toISOString();
  const topics: Bcf3Topic[] = [];

  for (const clash of clashes) {
    topics.push({
      guid: "bcf-clash-" + clash.id,
      topic_type: "Clash",
      topic_status: "Open",
      title: clash.summary,
      description: [clash.elementA, clash.elementB, String(Math.round(clash.volumeMm3))].join(" "),
      priority: "Critical",
      creation_date: now,
      viewpoints: [makeCamera(clash.at, [clash.elementA, clash.elementB], "vp-" + clash.id)],
    });
  }

  issues.forEach((issue, idx) => {
    const pt: Bcf3Vec3 = issue.at ? { x: issue.at.x, y: issue.at.y, z: 1200 } : { x: 0, y: 0, z: 1200 };
    const subj = issue.subject ?? "issue-" + String(idx);
    topics.push({
      guid: "bcf-issue-" + issue.kind + "-" + subj,
      topic_type: "Issue",
      topic_status: "Open",
      title: issue.kind,
      description: issue.message,
      priority: "Normal",
      creation_date: now,
      viewpoints: [makeCamera(pt, issue.subject ? [issue.subject] : [], "vp-iss-" + String(idx))],
    });
  });

  return JSON.stringify(
    {
      format: "bcf",
      version: "3.0",
      project: projectName,
      topics,
    },
    null,
    2,
  );
}

export function parseBcf3Topics(
  raw: string,
): { ok: true; topics: Bcf3Topic[] } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: "invalid_json" };
  }
  if (!json || typeof json !== "object") {
    return { ok: false, error: "invalid_payload" };
  }
  const obj = json as { topics?: unknown };
  if (!Array.isArray(obj.topics)) {
    return { ok: false, error: "missing_topics" };
  }
  const topics: Bcf3Topic[] = [];
  for (const item of obj.topics) {
    const t = item as Partial<Bcf3Topic>;
    if (typeof t?.guid !== "string" || typeof t?.title !== "string") continue;
    topics.push({
      guid: t.guid,
      topic_type: t.topic_type === "Clash" ? "Clash" : "Issue",
      topic_status: t.topic_status === "Resolved" ? "Resolved" : "Open",
      title: t.title,
      description: typeof t.description === "string" ? t.description : "",
      priority: t.priority === "Critical" ? "Critical" : "Normal",
      creation_date: typeof t.creation_date === "string" ? t.creation_date : new Date().toISOString(),
      viewpoints: Array.isArray(t.viewpoints) ? t.viewpoints : [],
    });
  }
  return { ok: true, topics };
}

export async function publishBcf3TopicsToServer(
  serverUrl: string,
  token: string,
  projectId: string,
  topics: readonly Bcf3Topic[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; synced: number } | { ok: false; error: string }> {
  const base = serverUrl.replace(/\/+$/, "");
  const endpoint = base + "/projects/" + encodeURIComponent(projectId) + "/bcf/topics";
  try {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ version: "3.0", topics }),
    });
    if (!res.ok) {
      return { ok: false, error: "http_" + String(res.status) };
    }
    return { ok: true, synced: topics.length };
  } catch (err) {
    return { ok: false, error: failureText(err) };
  }
}

/** Pull BCF 3.0 topics from an Amalgative Server project endpoint. */
export async function fetchBcf3TopicsFromServer(
  serverUrl: string,
  token: string,
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; topics: Bcf3Topic[] } | { ok: false; error: string }> {
  const base = serverUrl.replace(/\/+$/, "");
  const endpoint = base + "/projects/" + encodeURIComponent(projectId) + "/bcf/topics";
  try {
    const res = await fetchImpl(endpoint, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
      },
    });
    if (!res.ok) {
      return { ok: false, error: "http_" + String(res.status) };
    }
    const text = await res.text();
    return parseBcf3Topics(text);
  } catch (err) {
    return { ok: false, error: failureText(err) };
  }
}

/** Derive an eye/target camera pair from a BCF 3.0 viewpoint for `view3d:focusCamera`. */
export function cameraTargetFromBcf3Viewpoint(
  vp: Bcf3Viewpoint,
  distanceMm = 4000,
): {
  readonly eye: Bcf3Vec3;
  readonly target: Bcf3Vec3;
  readonly fov: number;
} {
  const eye = vp.perspective_camera.camera_view_point;
  const dir = vp.perspective_camera.camera_direction;
  const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
  const d = Math.max(200, distanceMm);
  return {
    eye: { x: eye.x, y: eye.y, z: eye.z },
    target: {
      x: eye.x + (dir.x / len) * d,
      y: eye.y + (dir.y / len) * d,
      z: eye.z + (dir.z / len) * d,
    },
    fov: vp.perspective_camera.field_of_view || 60,
  };
}
