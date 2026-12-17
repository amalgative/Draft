export const GCODE_POST_IDS = ["grbl", "linuxcnc", "mach3", "fanuc", "laser"] as const;
export type GcodePostId = (typeof GCODE_POST_IDS)[number];

export interface GcodePostProfile {
  readonly id: GcodePostId;
  readonly name: string;
  readonly preambleLines: readonly string[];
  readonly spindleOnCode: "M3" | "M4";
  readonly spindleOffCode: "M5";
  readonly programEndCode: "M2" | "M30";
  readonly wrapPercent: boolean;
  readonly supportsCannedCycles: boolean;
  readonly defaultExtension: "nc" | "ngc" | "tap";
}

export const POST_PROCESSORS: Readonly<Record<GcodePostId, GcodePostProfile>> = {
  grbl: {
    id: "grbl",
    name: "GRBL",
    preambleLines: ["G90 G17 G40 G49"],
    spindleOnCode: "M3",
    spindleOffCode: "M5",
    programEndCode: "M2",
    wrapPercent: false,
    supportsCannedCycles: false,
    defaultExtension: "nc",
  },
  linuxcnc: {
    id: "linuxcnc",
    name: "LinuxCNC",
    preambleLines: ["G90 G17 G40 G49", "G64 P0.05"],
    spindleOnCode: "M3",
    spindleOffCode: "M5",
    programEndCode: "M2",
    wrapPercent: false,
    supportsCannedCycles: true,
    defaultExtension: "ngc",
  },
  mach3: {
    id: "mach3",
    name: "Mach3",
    preambleLines: ["G90 G17 G40 G49 G80"],
    spindleOnCode: "M3",
    spindleOffCode: "M5",
    programEndCode: "M30",
    wrapPercent: false,
    supportsCannedCycles: true,
    defaultExtension: "tap",
  },
  fanuc: {
    id: "fanuc",
    name: "FANUC ISO",
    preambleLines: ["G90 G17 G40 G49 G80"],
    spindleOnCode: "M3",
    spindleOffCode: "M5",
    programEndCode: "M30",
    wrapPercent: true,
    supportsCannedCycles: true,
    defaultExtension: "nc",
  },
  laser: {
    id: "laser",
    name: "Laser / Plasma",
    preambleLines: ["G90 G17 G40 G49"],
    spindleOnCode: "M4",
    spindleOffCode: "M5",
    programEndCode: "M2",
    wrapPercent: false,
    supportsCannedCycles: false,
    defaultExtension: "nc",
  },
};

export function getPostProcessor(id?: string): GcodePostProfile {
  if (id && id in POST_PROCESSORS) {
    return POST_PROCESSORS[id as GcodePostId];
  }
  return POST_PROCESSORS.grbl;
}

export function formatPostHeader(
  post: GcodePostProfile,
  unitCode: "G20" | "G21",
  comment: string,
  spindleRpm: number,
  safeZLine: string,
): string[] {
  const setup = [unitCode, ...post.preambleLines.slice(0, 1)].join(" ");
  return [
    ...(post.wrapPercent ? ["%"] : []),
    comment,
    setup,
    ...post.preambleLines.slice(1),
    ...(spindleRpm > 0 ? [`${post.spindleOnCode} S${Math.round(spindleRpm)}`] : []),
    safeZLine,
  ];
}
