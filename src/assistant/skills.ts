import { t } from "../i18n/t";

/**
 * Reusable Assistant Skills & per-drawing Project Briefs.
 *
 * Starter skills resolve display strings through `i18n/t` so every locale gets
 * native-language workflows. Custom skills persist in `localStorage` and can be
 * imported/exported as Git-friendly `.amskill.json` files.
 */

export interface AssistantSkill {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly prompt: string;
  readonly builtIn?: boolean;
}

const SKILLS_STORAGE_KEY = "amdr.assistant.skills.v1";
const BRIEF_KEY_PREFIX = "amdr.assistant.brief.";
const MAX_CUSTOM_SKILLS = 50;

function readStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** 9 localized built-in starter skills covering BIM, Plan-to-BIM, CD Auto-Drafter, Node Graph, CAD, CAM, 3D, Visual Critic & Render. */
export function starterSkills(): readonly AssistantSkill[] {
  return [
    {
      id: "builtin.bimAudit",
      name: t("assistant.skill.bimAudit.name"),
      description: t("assistant.skill.bimAudit.desc"),
      prompt: t("assistant.skill.bimAudit.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.parametricGraph",
      name: t("assistant.skill.parametricGraph.name"),
      description: t("assistant.skill.parametricGraph.desc"),
      prompt: t("assistant.skill.parametricGraph.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.drawingCleanup",
      name: t("assistant.skill.drawingCleanup.name"),
      description: t("assistant.skill.drawingCleanup.desc"),
      prompt: t("assistant.skill.drawingCleanup.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.camCheck",
      name: t("assistant.skill.camCheck.name"),
      description: t("assistant.skill.camCheck.desc"),
      prompt: t("assistant.skill.camCheck.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.planTo3d",
      name: t("assistant.skill.planTo3d.name"),
      description: t("assistant.skill.planTo3d.desc"),
      prompt: t("assistant.skill.planTo3d.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.visualCritic",
      name: t("assistant.skill.visualCritic.name"),
      description: t("assistant.skill.visualCritic.desc"),
      prompt: t("assistant.skill.visualCritic.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.renderStylist",
      name: t("assistant.skill.renderStylist.name"),
      description: t("assistant.skill.renderStylist.desc"),
      prompt: t("assistant.skill.renderStylist.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.cdAutoDrafter",
      name: t("assistant.skill.cdAutoDrafter.name"),
      description: t("assistant.skill.cdAutoDrafter.desc"),
      prompt: t("assistant.skill.cdAutoDrafter.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.planToBim",
      name: t("assistant.skill.planToBim.name"),
      description: t("assistant.skill.planToBim.desc"),
      prompt: t("assistant.skill.planToBim.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.codeEgressAuditor",
      name: t("assistant.skill.codeEgressAuditor.name"),
      description: t("assistant.skill.codeEgressAuditor.desc"),
      prompt: t("assistant.skill.codeEgressAuditor.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.valueEngineer",
      name: t("assistant.skill.valueEngineer.name"),
      description: t("assistant.skill.valueEngineer.desc"),
      prompt: t("assistant.skill.valueEngineer.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.openBimGatekeeper",
      name: t("assistant.skill.openBimGatekeeper.name"),
      description: t("assistant.skill.openBimGatekeeper.desc"),
      prompt: t("assistant.skill.openBimGatekeeper.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.fmTwinArchitect",
      name: t("assistant.skill.fmTwinArchitect.name"),
      description: t("assistant.skill.fmTwinArchitect.desc"),
      prompt: t("assistant.skill.fmTwinArchitect.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.visualSelfCritic",
      name: t("assistant.skill.visualSelfCritic.name"),
      description: t("assistant.skill.visualSelfCritic.desc"),
      prompt: t("assistant.skill.visualSelfCritic.prompt"),
      builtIn: true,
    },
    {
      id: "builtin.projectArchitect",
      name: t("assistant.skill.projectArchitect.name"),
      description: t("assistant.skill.projectArchitect.desc"),
      prompt: t("assistant.skill.projectArchitect.prompt"),
      builtIn: true,
    },
  ];
}

function isValidSkillRecord(v: unknown): v is { id: string; name: string; description: string; prompt: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    o.id.trim().length > 0 &&
    typeof o.name === "string" &&
    o.name.trim().length > 0 &&
    typeof o.description === "string" &&
    typeof o.prompt === "string" &&
    o.prompt.trim().length > 0
  );
}

/** Load user-created custom skills from storage. Never throws. */
export function listCustomSkills(): readonly AssistantSkill[] {
  const store = readStorage();
  if (!store) return [];
  try {
    const raw = store.getItem(SKILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidSkillRecord)
      .slice(0, MAX_CUSTOM_SKILLS)
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        prompt: s.prompt,
        builtIn: false,
      }));
  } catch {
    return [];
  }
}

/** All skills: built-in starter skills followed by user custom skills. */
export function listSkills(): readonly AssistantSkill[] {
  return [...starterSkills(), ...listCustomSkills()];
}

function writeCustomSkills(list: readonly AssistantSkill[]): boolean {
  const store = readStorage();
  if (!store) return false;
  try {
    const clean = list
      .filter((s) => !s.builtIn)
      .slice(0, MAX_CUSTOM_SKILLS)
      .map(({ id, name, description, prompt }) => ({ id, name, description, prompt }));
    store.setItem(SKILLS_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** Save or update a custom skill. Returns the saved skill or null if invalid/full. */
export function saveCustomSkill(input: {
  id?: string;
  name: string;
  description?: string;
  prompt: string;
}): AssistantSkill | null {
  const name = input.name.trim();
  const prompt = input.prompt.trim();
  if (!name || !prompt) return null;
  const description = (input.description ?? "").trim();
  const id = (input.id ?? "").trim() || `custom.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`;
  const skill: AssistantSkill = { id, name, description, prompt, builtIn: false };
  const existing = listCustomSkills();
  const idx = existing.findIndex((s) => s.id === id);
  const next = idx >= 0 ? existing.map((s, i) => (i === idx ? skill : s)) : [...existing, skill];
  if (next.length > MAX_CUSTOM_SKILLS) return null;
  return writeCustomSkills(next) ? skill : null;
}

/** Delete a custom skill by id. Built-in skills cannot be removed. */
export function deleteCustomSkill(id: string): boolean {
  const existing = listCustomSkills();
  const next = existing.filter((s) => s.id !== id);
  if (next.length === existing.length) return false;
  return writeCustomSkills(next);
}

/** Export custom skills (or a supplied subset) as `.amskill.json` text. */
export function exportSkillsJson(skills: readonly AssistantSkill[] = listCustomSkills()): string {
  const payload = {
    format: "amalgative-draft-skills",
    version: 1,
    skills: skills.map(({ id, name, description, prompt }) => ({
      id,
      name,
      description,
      prompt,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export interface SkillImportResult {
  readonly ok: boolean;
  readonly imported: number;
  readonly error?: string;
}

/** Import and validate skills from `.amskill.json`. Never throws. */
export function importSkillsJson(raw: string): SkillImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, imported: 0, error: "invalid-json" };
  }
  const arr =
    Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === "object" &&
          !Array.isArray(parsed) &&
          Array.isArray((parsed as { skills?: unknown }).skills)
        ? ((parsed as { skills: unknown[] }).skills)
        : null;
  if (!arr) return { ok: false, imported: 0, error: "missing-skills-array" };

  const existing = [...listCustomSkills()];
  const byId = new Map(existing.map((s) => [s.id, s]));
  let imported = 0;
  for (const item of arr) {
    if (!isValidSkillRecord(item)) continue;
    const safeId = item.id.startsWith("builtin.") ? `custom.${item.id}` : item.id;
    byId.set(safeId, {
      id: safeId,
      name: item.name.trim(),
      description: item.description.trim(),
      prompt: item.prompt.trim(),
      builtIn: false,
    });
    imported++;
  }
  if (imported === 0) return { ok: false, imported: 0, error: "no-valid-skills" };
  if (!writeCustomSkills([...byId.values()])) {
    return { ok: false, imported: 0, error: "storage-unavailable" };
  }
  return { ok: true, imported };
}

/** Load the per-drawing Project Brief. */
export function getProjectBrief(drawingId: string): string {
  const store = readStorage();
  if (!store || !drawingId) return "";
  try {
    return store.getItem(`${BRIEF_KEY_PREFIX}${drawingId}`) ?? "";
  } catch {
    return "";
  }
}

/** Persist (or clear) the per-drawing Project Brief. */
export function setProjectBrief(drawingId: string, brief: string): void {
  const store = readStorage();
  if (!store || !drawingId) return;
  try {
    const trimmed = brief.trim();
    if (!trimmed) store.removeItem(`${BRIEF_KEY_PREFIX}${drawingId}`);
    else store.setItem(`${BRIEF_KEY_PREFIX}${drawingId}`, trimmed.slice(0, 4000));
  } catch {
    // Ignore storage quota/access errors.
  }
}
