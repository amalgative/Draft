import { describe, expect, it } from "vitest";
import { dwgSectionCrc } from "./dwgClassesWriter";
import {
  DWG_HEADER_FIELDS,
  DWG_HEADER_TRAILING_SHORTS,
  dwgHeaderFieldsFor,
  dwgHeaderFlags,
  dwgHeaderGeneration,
  readDwgHeaderSection,
  writeDwgHeaderSection,
  type DwgHeaderColor,
  type DwgHeaderSection,
} from "./dwgHeaderSection";
import { dwgLineweightMm, dwgLineweightToDxf370, DWG_LINEWEIGHT_BYLAYER } from "./dwg";
import { describePrivate, extractPath, privateJson, realName } from "../../testing/privateFixtures";
const fixture = privateJson("dwg-header-real.json");
/** The private extracts this file reads; see `src/testing/privateRoot.ts`. */
const PRIVATE = [extractPath("dwg-header-real.json")];

/**
 * ⛔⛔ **THE ORACLE IS THE REFERENCE APPLICATION'S BYTES, AND THE SECOND ORACLE
 * IS A DIFFERENT FORMAT.**
 *
 * Four real `AcDb:Header` sections — 4,118 bytes across **three generations**,
 * AC1024, AC1027 and AC1032 — are decoded, fed straight back into
 * {@link writeDwgHeaderSection}, and compared **byte for byte** with what
 * the reference application wrote. Nothing in that comparison passes through
 * Draft's judgement of what the bytes ought to be.
 *
 * ▶ And separately, **the decode is checked by NAME against the DXF twins of
 * the same drawings**. A DXF `HEADER` section lists the same variables in text,
 * so `$INSUNITS`, `$LTSCALE`, `$EXTMIN` and two hundred more can be read out of
 * a second file written by a second writer. That is the oracle a byte
 * comparison cannot be: **byte equality proves the walk is self-consistent; the
 * twin proves the walk has the right NAMES on the right bits.** Two adjacent
 * `BS`s swapped re-encode byte-identically and name two different variables.
 *
 * ## ⚠⚠ THE TWINS ARE NOT CONTEMPORANEOUS SAVES, AND THAT IS MEASURED
 *
 * `basement_v1.dxf` reports `$ACADVER AC1027` while `basement.dwg` is AC1032;
 * `6200-004 GUEST ROOM.dxf` reports AC1032 while its DWG is AC1024. **Each DXF
 * was exported from a later edit of the drawing**, so a variable the drafter
 * changed in between legitimately disagrees. Exactly four kinds do, and they are
 * named and asserted below rather than tolerated:
 *
 * | variable | why it moves |
 * |---|---|
 * | `EXTMIN` / `EXTMAX` | the drawing's extents, recomputed on every edit |
 * | `VERSIONGUID` | rewritten on every save, by design |
 * | `FINGERPRINTGUID` | stable per drawing — and the template's twin is a different drawing |
 * | `TDUPDATE` | the time of the later save |
 *
 * ⚠ `Amalagtive_template.dwt` and its twin are the one pair whose `$ACADVER`
 * matches the DWG, and **its `EXTMIN` and `EXTMAX` agree to the last bit**,
 * which is what shows the disagreements above are the drawings moving and not
 * the decode drifting.
 *
 * ## ⚠ THE CIRCULARITY, NAMED
 *
 * The reader and the writer share `DWG_HEADER_FIELDS`, so a field read at the
 * wrong bit and written back at the same wrong bit would cancel. Four things
 * break that circle, and none of them is the round trip:
 *
 * 1. the `RL` at bit 192 states where the handle stream starts, and the data and
 *    string walks reach exactly that bit without consulting it;
 * 2. the string stream's trailer declares its own length;
 * 3. the handle count is fixed by the prescription and the stream lands inside
 *    the declared area;
 * 4. the DXF twins, which no part of this code produced.
 */

interface Row {
  file: string;
  sha256: string;
  version: string;
  section: string;
  twin?: string;
  twinSha256?: string;
  twinVersion?: string;
  twinHeader?: Record<string, [string, string][]>;
}

const FILES = fixture as unknown as Row[];

const bytesOf = (b64: string): Uint8Array => {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

/** The first byte that differs, as a sentence, so a failure names a place. */
function firstDifference(mine: Uint8Array, refapp: Uint8Array): string | null {
  if (mine.length !== refapp.length) {
    return `wrote ${mine.length} bytes, the reference application wrote ${refapp.length}`;
  }
  for (let k = 0; k < refapp.length; k++) {
    if (mine[k] !== refapp[k]) {
      return (
        `byte ${k}: wrote 0x${mine[k]!.toString(16).padStart(2, "0")}, ` +
        `the reference application wrote 0x${refapp[k]!.toString(16).padStart(2, "0")}`
      );
    }
  }
  return null;
}

const START_SENTINEL = [
  0xcf, 0x7b, 0x1f, 0x23, 0xfd, 0xde, 0x38, 0xa9, 0x5f, 0x7c, 0x68, 0xb8, 0x4e, 0x6d, 0x33, 0x5f,
];
const END_SENTINEL = [
  0x30, 0x84, 0xe0, 0xdc, 0x02, 0x21, 0xc7, 0x56, 0xa0, 0x83, 0x97, 0x47, 0xb1, 0x92, 0xcc, 0xa0,
];

describePrivate("⚠ vacuity — the fixture is four real sections and three generations", PRIVATE, () => {
  it("is not an empty sweep", () => {
    expect(FILES).toHaveLength(4);
    expect(FILES.map((f) => f.version).sort()).toEqual(["AC1024", "AC1027", "AC1032", "AC1032"]);
    // ⚠ Every section is over 800 bytes; a truncated one would decode to a
    // plausible prefix and this file would report a clean sweep of nothing.
    for (const row of FILES) {
      expect(bytesOf(row.section).length, row.file).toBeGreaterThan(800);
      expect(row.sha256, row.file).toMatch(/^[0-9a-f]{64}$/);
    }
    const total = FILES.reduce((n, r) => n + bytesOf(r.section).length, 0);
    expect(total, "the corpus under comparison").toBe(4118);
  });

  it("⚠ three of the four carry a DXF twin, and the twins are LATER saves", () => {
    const twinned = FILES.filter((f) => f.twin);
    expect(twinned).toHaveLength(3);
    // ⚠⚠ This is the fact the disagreement list below rests on. Two of the three
    // twins were written by a NEWER release of the reference application than
    // the DWG beside them, which can only mean a later export — so a moving
    // variable is the drawing moving.
    expect(twinned.map((f) => `${f.version}/${f.twinVersion}`)).toEqual([
      "AC1032/AC1027",
      "AC1024/AC1032",
      "AC1032/AC1032",
    ]);
  });
});

describePrivate("⛔⛔ §9's header section, re-encoded to the reference application's own bytes", PRIVATE, () => {
  it.each(FILES.map((r) => [r.file, r] as const))(
    "%s re-encodes byte for byte",
    (_name, row) => {
      const section = bytesOf(row.section);
      const decoded = readDwgHeaderSection(section, row.version);
      const mine = writeDwgHeaderSection(decoded.section);
      expect(firstDifference(mine, section)).toBeNull();
    },
  );

  it("⚠ and that is 4,118 bytes, not four lucky prefixes", () => {
    let bytes = 0;
    for (const row of FILES) {
      const section = bytesOf(row.section);
      const mine = writeDwgHeaderSection(readDwgHeaderSection(section, row.version).section);
      expect(firstDifference(mine, section), row.file).toBeNull();
      bytes += section.length;
    }
    expect(bytes).toBe(4118);
  });
});

describePrivate("⚠⚠ the three streams agree with each other, in every file", PRIVATE, () => {
  it.each(FILES.map((r) => [r.file, r] as const))("%s", (_name, row) => {
    const section = bytesOf(row.section);
    const d = readDwgHeaderSection(section, row.version);

    // The sentinels, as literal bytes rather than as a relationship.
    expect([...section.subarray(0, 16)]).toEqual(START_SENTINEL);
    expect([...section.subarray(section.length - 16)]).toEqual(END_SENTINEL);
    // The area's declared length places the CRC and the closing sentinel.
    expect(section.length).toBe(24 + d.areaBytes + 2 + 16);

    /**
     * ⚠⚠ **The agreement the walk did not have to have.** The `RL` at bit 192
     * says where the handle stream begins. The data walk and the string walk
     * reach that bit without ever reading it — so this equality is a statement
     * about the field list being right, not about arithmetic being consistent.
     */
    expect(d.handleStart, "192 + sizeInBits is not where the handles start").toBe(
      192 + d.sizeInBits,
    );
    /** ⚠ And the string stream declares its own length, which is the second. */
    expect(d.declaredStringBits, "the trailer disagrees with the strings").toBe(d.stringBits);

    // ⚠ ONE bits, and fewer than a byte of them. A zero here is the difference
    // between this writer and the reference application in exactly one byte
    // per section.
    expect(d.padding.length).toBeGreaterThan(0);
    expect(d.padding.length).toBeLessThan(8);
    expect(d.padding.every((b) => b === 1), `padding was ${d.padding.join("")}`).toBe(true);

    // ⚠ The CRC recomputed from byte 16, seed 0xC0C1 — brute-forced, see the
    // module note. This is the one field the reference application checks that
    // Draft can check back.
    expect(d.crc).toBe(dwgSectionCrc(section.subarray(16, 24 + d.areaBytes)));
  });
});

/**
 * The DXF names this decode can be held to, and the group codes that carry them.
 *
 * ⚠ **Only variables DXF actually writes are here.** `ISOLINES`, `TEXTQLTY`,
 * `FACETRES`, `DIMALTMZF`, `DIMMZF`, `DIMALTMZS`, `DIMMZS`, `TSTACKALIGN`,
 * `TSTACKSIZE`, `OBSCUREDCOLOR` and `OBSCUREDLTYPE` are decoded and **absent
 * from all three twins** — §9 marks two of them "not present in DXF" and the
 * rest simply are not there. They are listed in the completeness test below so
 * that "unverified" is a number rather than a silence.
 */
const TWIN_NUMBERS: Record<string, [string, string[]]> = {
  REQUIREDVERSIONS: ["$REQUIREDVERSIONS", ["160"]],
  DIMASO: ["$DIMASO", ["70"]],
  DIMSHO: ["$DIMSHO", ["70"]],
  PLINEGEN: ["$PLINEGEN", ["70"]],
  ORTHOMODE: ["$ORTHOMODE", ["70"]],
  REGENMODE: ["$REGENMODE", ["70"]],
  FILLMODE: ["$FILLMODE", ["70"]],
  QTEXTMODE: ["$QTEXTMODE", ["70"]],
  PSLTSCALE: ["$PSLTSCALE", ["70"]],
  LIMCHECK: ["$LIMCHECK", ["70"]],
  USRTIMER: ["$USRTIMER", ["70"]],
  SKPOLY: ["$SKPOLY", ["70"]],
  ANGDIR: ["$ANGDIR", ["70"]],
  SPLFRAME: ["$SPLFRAME", ["70"]],
  MIRRTEXT: ["$MIRRTEXT", ["70"]],
  WORLDVIEW: ["$WORLDVIEW", ["70"]],
  TILEMODE: ["$TILEMODE", ["70"]],
  PLIMCHECK: ["$PLIMCHECK", ["70"]],
  VISRETAIN: ["$VISRETAIN", ["70"]],
  DISPSILH: ["$DISPSILH", ["70"]],
  PROXYGRAPHICS: ["$PROXYGRAPHICS", ["70"]],
  TREEDEPTH: ["$TREEDEPTH", ["70"]],
  LUNITS: ["$LUNITS", ["70"]],
  LUPREC: ["$LUPREC", ["70"]],
  AUNITS: ["$AUNITS", ["70"]],
  AUPREC: ["$AUPREC", ["70"]],
  ATTMODE: ["$ATTMODE", ["70"]],
  PDMODE: ["$PDMODE", ["70"]],
  USERI1: ["$USERI1", ["70"]],
  USERI2: ["$USERI2", ["70"]],
  USERI3: ["$USERI3", ["70"]],
  USERI4: ["$USERI4", ["70"]],
  USERI5: ["$USERI5", ["70"]],
  SPLINESEGS: ["$SPLINESEGS", ["70"]],
  SURFU: ["$SURFU", ["70"]],
  SURFV: ["$SURFV", ["70"]],
  SURFTYPE: ["$SURFTYPE", ["70"]],
  SURFTAB1: ["$SURFTAB1", ["70"]],
  SURFTAB2: ["$SURFTAB2", ["70"]],
  SPLINETYPE: ["$SPLINETYPE", ["70"]],
  SHADEDGE: ["$SHADEDGE", ["70"]],
  SHADEDIF: ["$SHADEDIF", ["70"]],
  UNITMODE: ["$UNITMODE", ["70"]],
  MAXACTVP: ["$MAXACTVP", ["70"]],
  CMLJUST: ["$CMLJUST", ["70"]],
  LTSCALE: ["$LTSCALE", ["40"]],
  TEXTSIZE: ["$TEXTSIZE", ["40"]],
  TRACEWID: ["$TRACEWID", ["40"]],
  SKETCHINC: ["$SKETCHINC", ["40"]],
  FILLETRAD: ["$FILLETRAD", ["40"]],
  THICKNESS: ["$THICKNESS", ["40"]],
  ANGBASE: ["$ANGBASE", ["50"]],
  PDSIZE: ["$PDSIZE", ["40"]],
  PLINEWID: ["$PLINEWID", ["40"]],
  USERR1: ["$USERR1", ["40"]],
  USERR2: ["$USERR2", ["40"]],
  USERR3: ["$USERR3", ["40"]],
  USERR4: ["$USERR4", ["40"]],
  USERR5: ["$USERR5", ["40"]],
  CHAMFERA: ["$CHAMFERA", ["40"]],
  CHAMFERB: ["$CHAMFERB", ["40"]],
  CHAMFERC: ["$CHAMFERC", ["40"]],
  CHAMFERD: ["$CHAMFERD", ["40"]],
  CMLSCALE: ["$CMLSCALE", ["40"]],
  CELTSCALE: ["$CELTSCALE", ["40"]],
  PSVPSCALE: ["$PSVPSCALE", ["40"]],
  PINSBASE: ["$PINSBASE", ["10", "20", "30"]],
  PEXTMIN: ["$PEXTMIN", ["10", "20", "30"]],
  PEXTMAX: ["$PEXTMAX", ["10", "20", "30"]],
  PLIMMIN: ["$PLIMMIN", ["10", "20"]],
  PLIMMAX: ["$PLIMMAX", ["10", "20"]],
  PELEVATION: ["$PELEVATION", ["40"]],
  PUCSORG: ["$PUCSORG", ["10", "20", "30"]],
  PUCSXDIR: ["$PUCSXDIR", ["10", "20", "30"]],
  PUCSYDIR: ["$PUCSYDIR", ["10", "20", "30"]],
  PUCSORTHOVIEW: ["$PUCSORTHOVIEW", ["70"]],
  PUCSORGTOP: ["$PUCSORGTOP", ["10", "20", "30"]],
  PUCSORGBOTTOM: ["$PUCSORGBOTTOM", ["10", "20", "30"]],
  PUCSORGLEFT: ["$PUCSORGLEFT", ["10", "20", "30"]],
  PUCSORGRIGHT: ["$PUCSORGRIGHT", ["10", "20", "30"]],
  PUCSORGFRONT: ["$PUCSORGFRONT", ["10", "20", "30"]],
  PUCSORGBACK: ["$PUCSORGBACK", ["10", "20", "30"]],
  INSBASE: ["$INSBASE", ["10", "20", "30"]],
  EXTMIN: ["$EXTMIN", ["10", "20", "30"]],
  EXTMAX: ["$EXTMAX", ["10", "20", "30"]],
  LIMMIN: ["$LIMMIN", ["10", "20"]],
  LIMMAX: ["$LIMMAX", ["10", "20"]],
  ELEVATION: ["$ELEVATION", ["40"]],
  UCSORG: ["$UCSORG", ["10", "20", "30"]],
  UCSXDIR: ["$UCSXDIR", ["10", "20", "30"]],
  UCSYDIR: ["$UCSYDIR", ["10", "20", "30"]],
  UCSORTHOVIEW: ["$UCSORTHOVIEW", ["70"]],
  UCSORGTOP: ["$UCSORGTOP", ["10", "20", "30"]],
  UCSORGBOTTOM: ["$UCSORGBOTTOM", ["10", "20", "30"]],
  UCSORGLEFT: ["$UCSORGLEFT", ["10", "20", "30"]],
  UCSORGRIGHT: ["$UCSORGRIGHT", ["10", "20", "30"]],
  UCSORGFRONT: ["$UCSORGFRONT", ["10", "20", "30"]],
  UCSORGBACK: ["$UCSORGBACK", ["10", "20", "30"]],
  DIMSCALE: ["$DIMSCALE", ["40"]],
  DIMASZ: ["$DIMASZ", ["40"]],
  DIMEXO: ["$DIMEXO", ["40"]],
  DIMDLI: ["$DIMDLI", ["40"]],
  DIMEXE: ["$DIMEXE", ["40"]],
  DIMRND: ["$DIMRND", ["40"]],
  DIMDLE: ["$DIMDLE", ["40"]],
  DIMTP: ["$DIMTP", ["40"]],
  DIMTM: ["$DIMTM", ["40"]],
  DIMFXL: ["$DIMFXL", ["40"]],
  DIMJOGANG: ["$DIMJOGANG", ["40"]],
  DIMTFILL: ["$DIMTFILL", ["70"]],
  DIMTOL: ["$DIMTOL", ["70"]],
  DIMLIM: ["$DIMLIM", ["70"]],
  DIMTIH: ["$DIMTIH", ["70"]],
  DIMTOH: ["$DIMTOH", ["70"]],
  DIMSE1: ["$DIMSE1", ["70"]],
  DIMSE2: ["$DIMSE2", ["70"]],
  DIMTAD: ["$DIMTAD", ["70"]],
  DIMZIN: ["$DIMZIN", ["70"]],
  DIMAZIN: ["$DIMAZIN", ["70"]],
  DIMARCSYM: ["$DIMARCSYM", ["70"]],
  DIMTXT: ["$DIMTXT", ["40"]],
  DIMCEN: ["$DIMCEN", ["40"]],
  DIMTSZ: ["$DIMTSZ", ["40"]],
  DIMALTF: ["$DIMALTF", ["40"]],
  DIMLFAC: ["$DIMLFAC", ["40"]],
  DIMTVP: ["$DIMTVP", ["40"]],
  DIMTFAC: ["$DIMTFAC", ["40"]],
  DIMGAP: ["$DIMGAP", ["40"]],
  DIMALTRND: ["$DIMALTRND", ["40"]],
  DIMALT: ["$DIMALT", ["70"]],
  DIMALTD: ["$DIMALTD", ["70"]],
  DIMTOFL: ["$DIMTOFL", ["70"]],
  DIMSAH: ["$DIMSAH", ["70"]],
  DIMTIX: ["$DIMTIX", ["70"]],
  DIMSOXD: ["$DIMSOXD", ["70"]],
  DIMADEC: ["$DIMADEC", ["70"]],
  DIMDEC: ["$DIMDEC", ["70"]],
  DIMTDEC: ["$DIMTDEC", ["70"]],
  DIMALTU: ["$DIMALTU", ["70"]],
  DIMALTTD: ["$DIMALTTD", ["70"]],
  DIMAUNIT: ["$DIMAUNIT", ["70"]],
  DIMFRAC: ["$DIMFRAC", ["70"]],
  DIMLUNIT: ["$DIMLUNIT", ["70"]],
  DIMDSEP: ["$DIMDSEP", ["70"]],
  DIMTMOVE: ["$DIMTMOVE", ["70"]],
  DIMJUST: ["$DIMJUST", ["70"]],
  DIMSD1: ["$DIMSD1", ["70"]],
  DIMSD2: ["$DIMSD2", ["70"]],
  DIMTOLJ: ["$DIMTOLJ", ["70"]],
  DIMTZIN: ["$DIMTZIN", ["70"]],
  DIMALTZ: ["$DIMALTZ", ["70"]],
  DIMALTTZ: ["$DIMALTTZ", ["70"]],
  DIMUPT: ["$DIMUPT", ["70"]],
  DIMATFIT: ["$DIMATFIT", ["70"]],
  DIMFXLON: ["$DIMFXLON", ["70"]],
  DIMTXTDIRECTION: ["$DIMTXTDIRECTION", ["70"]],
  DIMLWD: ["$DIMLWD", ["70"]],
  DIMLWE: ["$DIMLWE", ["70"]],
  INSUNITS: ["$INSUNITS", ["70"]],
  CEPSNTYPE: ["$CEPSNTYPE", ["380"]],
  SORTENTS: ["$SORTENTS", ["280"]],
  INDEXCTL: ["$INDEXCTL", ["280"]],
  HIDETEXT: ["$HIDETEXT", ["280"]],
  XCLIPFRAME: ["$XCLIPFRAME", ["280"]],
  DIMASSOC: ["$DIMASSOC", ["280"]],
  HALOGAP: ["$HALOGAP", ["280"]],
  INTERSECTIONCOLOR: ["$INTERSECTIONCOLOR", ["70"]],
  INTERSECTIONDISPLAY: ["$INTERSECTIONDISPLAY", ["280"]],
  CAMERADISPLAY: ["$CAMERADISPLAY", ["290"]],
  STEPSPERSEC: ["$STEPSPERSEC", ["40"]],
  STEPSIZE: ["$STEPSIZE", ["40"]],
  DWFPREC3D: ["$3DDWFPREC", ["40"]],
  LENSLENGTH: ["$LENSLENGTH", ["40"]],
  CAMERAHEIGHT: ["$CAMERAHEIGHT", ["40"]],
  SOLIDHIST: ["$SOLIDHIST", ["280"]],
  SHOWHIST: ["$SHOWHIST", ["280"]],
  PSOLWIDTH: ["$PSOLWIDTH", ["40"]],
  PSOLHEIGHT: ["$PSOLHEIGHT", ["40"]],
  LOFTANG1: ["$LOFTANG1", ["40"]],
  LOFTANG2: ["$LOFTANG2", ["40"]],
  LOFTMAG1: ["$LOFTMAG1", ["40"]],
  LOFTMAG2: ["$LOFTMAG2", ["40"]],
  LOFTPARAM: ["$LOFTPARAM", ["70"]],
  LOFTNORMALS: ["$LOFTNORMALS", ["280"]],
  LATITUDE: ["$LATITUDE", ["40"]],
  LONGITUDE: ["$LONGITUDE", ["40"]],
  NORTHDIRECTION: ["$NORTHDIRECTION", ["40"]],
  TIMEZONE: ["$TIMEZONE", ["70"]],
  LIGHTGLYPHDISPLAY: ["$LIGHTGLYPHDISPLAY", ["280"]],
  TILEMODELIGHTSYNCH: ["$TILEMODELIGHTSYNCH", ["280"]],
  DWFFRAME: ["$DWFFRAME", ["280"]],
  DGNFRAME: ["$DGNFRAME", ["280"]],
  CSHADOW: ["$CSHADOW", ["280"]],
};

const TWIN_STRINGS: Record<string, [string, string]> = {
  MENUNAME: ["$MENU", "1"],
  DIMPOST: ["$DIMPOST", "1"],
  DIMAPOST: ["$DIMAPOST", "1"],
  HYPERLINKBASE: ["$HYPERLINKBASE", "1"],
  STYLESHEET: ["$STYLESHEET", "1"],
  FINGERPRINTGUID: ["$FINGERPRINTGUID", "2"],
  VERSIONGUID: ["$VERSIONGUID", "2"],
  PROJECTNAME: ["$PROJECTNAME", "1"],
};

/** ⚠ Relative, because these are doubles that travelled through a text format. */
const near = (a: number, b: number): boolean =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

interface TwinVerdict {
  agree: string[];
  disagree: string[];
  absent: string[];
}

function againstTwin(row: Row): TwinVerdict {
  const header = row.twinHeader!;
  const d = readDwgHeaderSection(bytesOf(row.section), row.version);
  const { values, strings } = d.section;
  const verdict: TwinVerdict = { agree: [], disagree: [], absent: [] };

  const group = (name: string, code: string): string | undefined =>
    header[name]?.find((p) => p[0] === code)?.[1];

  const record = (name: string, ok: boolean | undefined) => {
    if (ok === undefined) verdict.absent.push(name);
    else if (ok) verdict.agree.push(name);
    else verdict.disagree.push(name);
  };

  for (const [name, [dxfName, codes]] of Object.entries(TWIN_NUMBERS)) {
    const mine = values[name];
    if (mine === undefined) continue;
    const got = codes.map((c) => group(dxfName, c));
    if (got.some((g) => g === undefined)) {
      record(name, undefined);
      continue;
    }
    if (Array.isArray(mine)) {
      record(name, mine.every((v, i) => near(v, Number(got[i]))));
    } else if (typeof mine === "number") {
      // ⚠ Real-valued groups compare with a tolerance; integer groups do not.
      const exact = codes[0] !== "40" && codes[0] !== "50";
      record(name, exact ? mine === Number(got[0]) : near(mine, Number(got[0])));
    }
  }
  for (const [name, [dxfName, code]] of Object.entries(TWIN_STRINGS)) {
    const mine = strings[name];
    if (mine === undefined) continue;
    const got = group(dxfName, code);
    record(name, got === undefined ? undefined : got === mine);
  }
  // ⚠⚠ §9 packs eight variables into one long, and DXF writes them separately.
  // ⛔⛔ **ALL EIGHT ARE CHECKABLE AND ALL EIGHT AGREE.** The eighth was listed
  // as a standing DISAGREEMENT until 2026-09-20 — not because the files
  // disagreed, but because this comparison put a DWG lineweight INDEX next to a
  // DXF group 370 and called two spellings of ByLayer a mismatch. See the
  // CELWEIGHT case at the foot of this file.
  const flags = dwgHeaderFlags(values.FLAGS as number);
  const bit = (name: string, mine: boolean | number, code: string) => {
    const got = group(name, code);
    record(name.slice(1), got === undefined ? undefined : Number(mine) === Number(got));
  };
  bit("$LWDISPLAY", flags.lwdisplay, "290");
  bit("$XEDIT", flags.xedit, "290");
  bit("$EXTNAMES", flags.extnames, "290");
  bit("$PSTYLEMODE", flags.pstylemode, "290");
  bit("$OLESTARTUP", flags.olestartup, "290");
  bit("$ENDCAPS", flags.endcaps, "280");
  bit("$JOINSTYLE", flags.joinstyle, "280");
  /**
   * ⚠⚠ **THROUGH `dwgLineweightToDxf370`, which is the whole correction.** The
   * seven `bit` calls above compare like with like; this one cannot, because
   * §9 stores an INDEX into the format's lineweight enum and §7.1's group 370
   * stores the WIDTH. **29 and −1 are the same value in two notations.**
   */
  bit("$CELWEIGHT", dwgLineweightToDxf370(flags.celweightIndex) ?? Number.NaN, "370");
  return verdict;
}

describePrivate("⛔⛔ the second oracle — the DXF twins, by NAME", PRIVATE, () => {
  /**
   * ⚠⚠ **The disagreements are enumerated, not tolerated.** A test that
   * asserted "at least N agree" would pass while a variable silently started
   * disagreeing. This asserts the exact set on both sides.
   */
  const EXPECTED_DISAGREEMENTS: Record<string, string[]> = {
    /**
     * ⚠ basement_v1.dxf is an AC1027 export of a later edit: the extents moved
     * and the save rewrote VERSIONGUID.
     *
     * ⛔⛔ **CELWEIGHT LEFT THIS LIST ON 2026-09-20, and the note beside it —
     * *"CELWEIGHT is the one real unknown"* — is why it sat here so long.** It
     * was not an unknown and it was not a disagreement. It was a unit error in
     * the comparison two dozen lines up, wearing the authority of an enumerated
     * exception list. *An exception list is a claim that each entry was looked
     * at*; three entries here were, and the fourth was inherited.
     */
    "basement.dwg": ["EXTMIN", "EXTMAX", "VERSIONGUID"],
    [realName("6200-004 GUEST ROOM.dwg")]: ["EXTMIN", "VERSIONGUID"],
    // ⚠ The template's twin is a different drawing derived from it, so even its
    // FINGERPRINTGUID differs — and its EXTMIN and EXTMAX still agree exactly.
    "Amalagtive_template.dwt": ["FINGERPRINTGUID", "VERSIONGUID"],
  };

  it.each(FILES.filter((r) => r.twin).map((r) => [r.file, r] as const))(
    "%s agrees with its twin on every name but the ones that moved",
    (file, row) => {
      const v = againstTwin(row);
      expect(v.disagree.sort()).toEqual([...EXPECTED_DISAGREEMENTS[file]!].sort());
      expect(v.agree.length, "how many names the twin corroborates").toBeGreaterThanOrEqual(204);
    },
  );

  it("⚠⚠ 204 names agree in ALL THREE twinned pairs — CELWEIGHT is the 204th", () => {
    const counts = new Map<string, number>();
    for (const row of FILES.filter((r) => r.twin)) {
      for (const name of againstTwin(row).agree) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const inAllThree = [...counts.entries()].filter(([, n]) => n === 3).map(([k]) => k);
    // ⚠⚠ **204, up from 203 on 2026-09-20** — and the name that moved is the
    // one this file used to carry as an unresolved disagreement. *A count of
    // agreements is a heading, and headings rot*: it says 204 because it was
    // re-measured, not because one was added to it.
    expect(inAllThree).toHaveLength(204);
    // ⚠ Spot names from every corner of the section, so a shrinking list cannot
    // stay at 203 by swapping one variable for another.
    for (const name of [
      "INSUNITS",
      "LTSCALE",
      "LUNITS",
      "PEXTMIN",
      "UCSORGBACK",
      "DIMATFIT",
      "MENUNAME",
      "DIMPOST",
      "PROJECTNAME",
      "CSHADOW",
      "XEDIT",
      // ⚠ The 204th, named here so it cannot quietly leave again — it spent a
      // day and a half on the disagreement list for a unit error.
      "CELWEIGHT",
    ]) {
      expect(inAllThree, `${name} stopped agreeing with the twins`).toContain(name);
    }
  });

  it("⛔ EXTMIN and EXTMAX agree exactly in the ONE contemporaneous pair", () => {
    const row = FILES.find((r) => r.file === "Amalagtive_template.dwt")!;
    const d = readDwgHeaderSection(bytesOf(row.section), row.version);
    expect(d.section.values.EXTMIN as number[]).toEqual([-904.5, -33.217146796665475, 0]);
    expect(d.section.values.EXTMAX as number[]).toEqual([-492, 823.3601504394861, 0]);
    /**
     * ⚠⚠ **The twin's own text, and it is NOT byte-equal — it is 16 significant
     * figures where a double needs 17.** `-904.4999999999999` parses to a double
     * 1.1e-16 away from the `-904.5` the DWG carries. So a DXF twin can
     * corroborate a coordinate to about fifteen figures and **cannot** settle
     * the last bit of one; every numeric comparison in this file is relative for
     * that reason, and this is the measurement that says why.
     */
    const twin = row.twinHeader!.$EXTMIN!.map((p) => p[1]);
    expect(twin).toEqual(["-904.4999999999999", "-33.21714679666547", "0.0"]);
    expect(Number(twin[0]) === -904.5, "the twin's text is a different double").toBe(false);
    expect(Math.abs(Number(twin[0]) + 904.5)).toBeLessThan(1e-12);
  });

  /**
   * ⛔⛔ **RESOLVED 2026-09-20, AND THE PIN THAT STOOD HERE WAS RIGHT TO EXIST
   * AND WRONG ABOUT WHAT IT WAS WAITING FOR.**
   *
   * It read: *"§9 says `CELWEIGHT = FLAGS & 0x1F`. That is 29 in all three
   * twinned drawings, and all three twins say `$CELWEIGHT −1`, which
   * `dwgLineweightMm`'s enum places at index 28. One of the two is off by one
   * and nothing here settles which."*
   *
   * **The enum was the wrong half, and nothing in this file could ever have
   * said so** — `FLAGS` is `0xa1d` in 21 of 21 corpus drawings, so the header
   * has exactly one value of CELWEIGHT to show and no contrast to offer. What
   * settled it is the ENTITY lineweight `RC`, where the twin spells the
   * sentinels apart (`370` absent for ByLayer, `-2` for ByBlock): **29 is
   * `BYLAYER`, 30 is `BYBLOCK`**, measured on 11,532 entities across four types
   * and both generations. See `DWG_LINEWEIGHT_BYLAYER` and `dwgEntityInk.test.ts`.
   *
   * ⚠⚠ **So `29` and `−1` were never two answers.** They are one fact in two
   * spellings, and this case now asserts the BRIDGE rather than the two ends:
   * the index the header carries must be the index `dwgLineweightMm` calls
   * ByLayer, and the twin's word for that index is `-1`. ⛔ A test that only
   * pinned both numbers would go on passing if the enum moved again — which is
   * precisely how the old one passed for a day and a half while naming 28.
   */
  it("⛔⛔ CELWEIGHT is BYLAYER, and the twins' −1 is the same fact spelled in DXF", () => {
    for (const row of FILES.filter((r) => r.twin)) {
      const d = readDwgHeaderSection(bytesOf(row.section), row.version);
      const index = dwgHeaderFlags(d.section.values.FLAGS as number).celweightIndex;
      // ⚠ The measurement, unchanged — what it MEANS is the line after it.
      expect(index, row.file).toBe(29);
      expect(index, `${row.file}: CELWEIGHT is not ByLayer`).toBe(DWG_LINEWEIGHT_BYLAYER);
      expect(dwgLineweightMm(index), `${row.file}: ByLayer is not a width`).toBeNull();
      expect(row.twinHeader!.$CELWEIGHT?.[0]?.[1], row.file).toBe("-1");
    }
  });

  /**
   * ⚠⚠ **WHY THE ANSWER COULD NOT COME FROM HERE, stated as a measurement so
   * nobody spends another afternoon looking.** Every drawing in the corpus
   * carries the same `FLAGS` long, so *every* one of §9's eight variables is a
   * constant across the corpus and none of them can be scored against anything.
   *
   * ⚠ It also goes red the day a drawing with a non-default CELWEIGHT arrives —
   * which is the file this question wanted and never got.
   */
  it("⛔ FLAGS is the SAME LONG in all four sections — the header had no contrast to give", () => {
    const longs = new Set(
      FILES.map((r) => readDwgHeaderSection(bytesOf(r.section), r.version).section.values.FLAGS),
    );
    expect([...longs], "a drawing with different FLAGS has arrived — re-score §9's eight").toEqual([
      0xa1d,
    ]);
  });
});

describePrivate("⚠ what §9 says and the files contradict", PRIVATE, () => {
  it("⚠⚠ MENUNAME is present in R2010, R2013 and R2018 — §9 gates it to R13-R18", () => {
    expect(DWG_HEADER_FIELDS.some((f) => f.name === "MENUNAME" && f.gate === undefined)).toBe(true);
    for (const row of FILES) {
      const d = readDwgHeaderSection(bytesOf(row.section), row.version);
      expect(d.section.strings.MENUNAME, row.file).toBe(".");
    }
  });

  it("⚠⚠ the first unknown double is §9's stated default in every file", () => {
    // ⚠ This is the single best signal that bit 224 is the right starting bit:
    // it is a value nothing here chose and §9 printed.
    for (const row of FILES) {
      const d = readDwgHeaderSection(bytesOf(row.section), row.version);
      expect(d.section.values.unknownBd1, row.file).toBe(412148564080);
      expect(d.section.values.unknownBd2, row.file).toBe(1);
      expect(d.section.values.unknownBd3, row.file).toBe(1);
      expect(d.section.values.unknownBd4, row.file).toBe(1);
    }
  });

  it("⚠ §9's stated defaults for the two unknown longs are NOT what files carry", () => {
    // ⚠⚠ §9 says 24 and 0. A writer that trusted that would produce a section
    // that reads back perfectly and differs from the reference application in
    // eight bytes.
    const values = FILES.map(
      (r) => readDwgHeaderSection(bytesOf(r.section), r.version).section.values,
    );
    expect(values.map((v) => v.unknownBl1)).toEqual([2455436, 2455436, 2455436, 2455436]);
    expect(values.map((v) => v.unknownBl2)).toEqual([53005162, 53005162, 53005162, 53005162]);
    // ⚠⚠ Constant across four files and two drawing families, and NEITHER is
    // §9's default. A writer that trusted §9 would produce a section that reads
    // back perfectly and differs from the reference application in eight bytes.
    expect(values[0]!.unknownBl1).not.toBe(24);
    expect(values[0]!.unknownBl2).not.toBe(0);
    // ⚠ The three R2004+ longs are NOT constant — the title block drawing
    // carries different ones, so they are file data and cannot be defaulted.
    expect(new Set(values.map((v) => v.unknownBl3)).size, "file data, not a constant").toBe(2);
  });

  it("⚠ the four unknown strings are 'm' and three empties, in every file", () => {
    for (const row of FILES) {
      const s = readDwgHeaderSection(bytesOf(row.section), row.version).section.strings;
      expect([s.unknownTv1, s.unknownTv2, s.unknownTv3, s.unknownTv4], row.file).toEqual([
        "m",
        "",
        "",
        "",
      ]);
    }
  });

  it("⚠ the R2013+ handle is the whole difference between 46 handles and 47", () => {
    const counts = FILES.map((r) => {
      const d = readDwgHeaderSection(bytesOf(r.section), r.version);
      return [r.version, Object.keys(d.section.handles).length] as const;
    });
    expect(counts).toEqual([
      ["AC1032", 47],
      ["AC1024", 46],
      ["AC1032", 47],
      ["AC1027", 47],
    ]);
    // ⚠⚠ TWO fields are R2013+, not one: REQUIREDVERSIONS as well as the
    // dictionary handle. The handle count differs by one because only one of
    // them is a handle — and reading the difference as "one field" would put
    // every later handle 27 bits out in an R2010 file.
    expect(dwgHeaderFieldsFor("R2010", 0)).toHaveLength(dwgHeaderFieldsFor("R2013", 0).length - 2);
    expect(DWG_HEADER_FIELDS.filter((f) => f.gate === "r2013+").map((f) => f.name)).toEqual([
      "REQUIREDVERSIONS",
      "DICT_UNKNOWN_R2013",
    ]);
  });

  it("⛔ CEPSNTYPE is 0 everywhere, so CPSNID has never been seen", () => {
    for (const row of FILES) {
      const d = readDwgHeaderSection(bytesOf(row.section), row.version);
      expect(d.section.values.CEPSNTYPE, row.file).toBe(0);
      expect(d.section.handles.CPSNID, row.file).toBeUndefined();
    }
    // ⚠ And the gate is real code, not a comment: ask for it and it appears.
    expect(dwgHeaderFieldsFor("R2018", 3).some((f) => f.name === "CPSNID")).toBe(true);
    expect(dwgHeaderFieldsFor("R2018", 0).some((f) => f.name === "CPSNID")).toBe(false);
  });

  it("⛔ no colour in any file carries a name or a book name", () => {
    // ⚠⚠ A measured absence, written down because the writer's branch for those
    // two strings is therefore UNEXERCISED by anything in this repository.
    for (const row of FILES) {
      const d = readDwgHeaderSection(bytesOf(row.section), row.version);
      for (const name of ["CECOLOR", "DIMTFILLCLR", "DIMCLRD", "DIMCLRE", "DIMCLRT", "INTERFERECOLOR"]) {
        expect((d.section.values[name] as DwgHeaderColor).flags, `${row.file} ${name}`).toBe(0);
      }
    }
  });

  it("⚠ the fifth and sixth trailing shorts are zero in every file — the weak claim", () => {
    for (const row of FILES) {
      const d = readDwgHeaderSection(bytesOf(row.section), row.version);
      expect(d.section.trailingShorts).toHaveLength(DWG_HEADER_TRAILING_SHORTS);
      expect([d.section.trailingShorts[4], d.section.trailingShorts[5]], row.file).toEqual([0, 0]);
      // ⚠ And the first four are file-specific noise, which is why they cannot
      // be defaulted: four distinct values per file, no pattern across files.
      expect(new Set(d.section.trailingShorts.slice(0, 4)).size, row.file).toBe(4);
    }
  });

  it("⚠ bytes 20..23 are zero in every file", () => {
    for (const row of FILES) {
      expect(readDwgHeaderSection(bytesOf(row.section), row.version).section.unknownLong).toBe(0);
    }
  });
});

/**
 * ⚠⚠ **THE NEAR MISSES — every one of these round-trips and differs from the
 * reference application.**
 *
 * `dwgBitWriter.ts` states the rule this rests on: several spellings of the same
 * value read back identically, so a writer cannot be checked by reading its own
 * output. Each mutant below is a decision that was WRONG in an earlier draft of
 * this file, re-applied on purpose, to show the byte comparison is what catches
 * it and that nothing else would.
 */
describePrivate("⛔⛔ mutants the byte comparison catches and a round trip does not", PRIVATE, () => {
  const row = FILES[0]!;
  const section = bytesOf(row.section);
  const decoded = readDwgHeaderSection(section, row.version);

  const mutate = (change: (s: DwgHeaderSection) => DwgHeaderSection): string | null =>
    firstDifference(writeDwgHeaderSection(change(decoded.section)), section);

  it("zero padding instead of ONE bits differs — and only in the last byte", () => {
    /**
     * ⚠ The writer pads with ones and there is no option to do otherwise, so
     * this mutant is applied to the OUTPUT: flip the padding bits of a correct
     * section and show the section is no longer the reference application's.
     * That is the whole
     * claim — the reader cannot tell, because it stops before them.
     */
    const mine = writeDwgHeaderSection(decoded.section);
    const lastAreaByte = 24 + decoded.areaBytes - 1;
    const mask = (1 << decoded.padding.length) - 1;
    const flipped = Uint8Array.from(mine);
    flipped[lastAreaByte] = flipped[lastAreaByte]! & ~mask;
    expect(firstDifference(flipped, section)).toBe(
      `byte ${lastAreaByte}: wrote 0x${flipped[lastAreaByte]!.toString(16).padStart(2, "0")}, ` +
        `the reference application wrote 0x${section[lastAreaByte]!.toString(16).padStart(2, "0")}`,
    );
  });

  it("§9's stated default for the unknown longs differs", () => {
    expect(mutate((s) => ({ ...s, values: { ...s.values, unknownBl1: 24, unknownBl2: 0 } }))).not.toBeNull();
  });

  it("dropping the four varying trailing shorts to zero differs", () => {
    expect(mutate((s) => ({ ...s, trailingShorts: [0, 0, 0, 0, 0, 0] }))).not.toBeNull();
  });

  it("an empty MENUNAME differs — the string §9 says is not there", () => {
    expect(mutate((s) => ({ ...s, strings: { ...s.strings, MENUNAME: "" } }))).not.toBeNull();
  });

  it("swapping two adjacent BS variables differs", () => {
    // ⚠⚠ LUNITS and LUPREC are 4 and 5 in `basement.dwg`. Swapped, the section
    // is legal, re-reads perfectly, and tells any program reading it that the
    // drawing uses architectural units to four places instead of five.
    expect(mutate((s) => ({ ...s, values: { ...s.values, LUNITS: 5, LUPREC: 4 } }))).not.toBeNull();
  });

  it("a handle whose CODE changed differs, with the value untouched", () => {
    expect(
      mutate((s) => ({ ...s, handles: { ...s.handles, CLAYER: { ...s.handles.CLAYER!, code: 3 } } })),
    ).not.toBeNull();
  });
});

describePrivate("⚠ the writer refuses rather than inventing", PRIVATE, () => {
  const row = FILES[0]!;
  const good = readDwgHeaderSection(bytesOf(row.section), row.version).section;

  it("a missing numeric variable", () => {
    const values = { ...good.values };
    delete (values as Record<string, unknown>).LTSCALE;
    expect(() => writeDwgHeaderSection({ ...good, values })).toThrow(/LTSCALE/);
  });

  it("a missing string", () => {
    const strings = { ...good.strings };
    delete (strings as Record<string, unknown>).DIMPOST;
    expect(() => writeDwgHeaderSection({ ...good, strings })).toThrow(/DIMPOST/);
  });

  it("a missing handle", () => {
    const handles = { ...good.handles };
    delete (handles as Record<string, unknown>).CLAYER;
    expect(() => writeDwgHeaderSection({ ...good, handles })).toThrow(/CLAYER/);
  });

  it("a point with the wrong number of coordinates", () => {
    expect(() =>
      writeDwgHeaderSection({ ...good, values: { ...good.values, EXTMIN: [0, 0] } }),
    ).toThrow(/EXTMIN/);
  });

  it("the wrong number of trailing shorts", () => {
    expect(() => writeDwgHeaderSection({ ...good, trailingShorts: [0, 0, 0, 0] })).toThrow(
      /trailing shorts/,
    );
  });

  it("⛔ a section that did not decrypt", () => {
    const junk = bytesOf(row.section).slice();
    junk[0] = 0;
    expect(() => readDwgHeaderSection(junk, row.version)).toThrow(/sentinel/);
  });
});

/** ⚠ Split out of the suite above on 2026-10-10: it builds its input by hand, so it runs
 * without the private root that suite's extract needs. */
describe("⛔ dwgHeaderGeneration, on the versions with no header string stream", () => {
  it("⛔ a generation with no string stream", () => {
    expect(() => dwgHeaderGeneration("AC1018")).toThrow(/AC1024/);
    expect(() => dwgHeaderGeneration("AC1021")).toThrow(/AC1024/);
    expect(dwgHeaderGeneration("AC1032")).toBe("R2018");
  });
});

describePrivate("⚠ the round trip, and it is the WEAK test", PRIVATE, () => {
  /**
   * ⚠⚠ Kept, and labelled. Every mutant above passes this. It is here for one
   * thing only: it exercises the writer on values the real files do not carry.
   */
  it("a decode of a re-encode is the same decode", () => {
    for (const row of FILES) {
      const section = bytesOf(row.section);
      const first = readDwgHeaderSection(section, row.version);
      const again = readDwgHeaderSection(writeDwgHeaderSection(first.section), row.version);
      expect(again.section, row.file).toEqual(first.section);
      expect(again.sizeInBits, row.file).toBe(first.sizeInBits);
      expect(again.areaBytes, row.file).toBe(first.areaBytes);
    }
  });
});

describe("⚠ how much of the section is verified, as a number", () => {
  /**
   * ⚠⚠ **This is the boundary, stated.** `DWG_HEADER_FIELDS` names every field
   * the walk decodes. Only some of them have a DXF name a twin can check, and
   * the rest are verified only by the bytes agreeing — which proves position,
   * not meaning.
   */
  it("names the decoded fields, the twin-checked fields and the remainder", () => {
    const decoded = dwgHeaderFieldsFor("R2018", 0);
    expect(decoded).toHaveLength(298);

    const checkable = new Set([...Object.keys(TWIN_NUMBERS), ...Object.keys(TWIN_STRINGS)]);
    const inPrescription = decoded.filter((f) => checkable.has(f.name));
    expect(inPrescription).toHaveLength(201);

    // ⚠ 47 handles: the twins name what they POINT AT, not the handle, so none
    // of them is checked here. Resolving them needs the object map and is not
    // this file's work.
    expect(decoded.filter((f) => f.type === "H")).toHaveLength(47);

    /**
     * ⚠⚠ **The unverified remainder, named rather than counted.** Every field
     * below is decoded at a position the bytes confirm and carries a meaning
     * nothing on this machine corroborates.
     */
    const unnamed = decoded
      .filter((f) => f.type !== "H" && !checkable.has(f.name))
      .map((f) => f.name);
    expect(unnamed.sort()).toEqual(
      [
        // §9 gives these no name at all.
        "unknownBd1",
        "unknownBd2",
        "unknownBd3",
        "unknownBd4",
        "unknownBd5",
        "unknownBd6",
        "unknownBl1",
        "unknownBl10",
        "unknownBl2",
        "unknownBl3",
        "unknownBl4",
        "unknownBl5",
        "unknownBl6",
        "unknownBl7",
        "unknownBl8",
        "unknownBl9",
        "unknownB1",
        "unknownB2",
        "unknownTv1",
        "unknownTv2",
        "unknownTv3",
        "unknownTv4",
        // §9 names these and DXF does not write them, so no twin can check them.
        "DIMALTMZF",
        "DIMALTMZS",
        "DIMMZF",
        "DIMMZS",
        "FACETRES",
        "ISOLINES",
        "OBSCUREDCOLOR",
        "OBSCUREDLTYPE",
        "PELLIPSE",
        "TEXTQLTY",
        "TSTACKALIGN",
        "TSTACKSIZE",
        // Decoded and checked only indirectly.
        "CECOLOR",
        "DIMCLRD",
        "DIMCLRE",
        "DIMCLRT",
        "DIMTFILLCLR",
        "INTERFERECOLOR",
        "FLAGS",
        "HANDSEED",
        "TDCREATE_DAY",
        "TDCREATE_MS",
        "TDINDWG_DAY",
        "TDINDWG_MS",
        "TDUPDATE_DAY",
        "TDUPDATE_MS",
        "TDUSRTIMER_DAY",
        "TDUSRTIMER_MS",
      ].sort(),
    );
  });
});
