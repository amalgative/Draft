import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import {
  auralizeTheaterModel,
  encodeWavPcm16Stereo,
  playAuralizedPreviewInBrowser,
  synthesizeDrySource,
} from "./acousticAuralizer";

describe("Theater Acoustic Auralization & WAV RIR Synthesizer", () => {
  it("synthesizes a valid 44.1kHz stereo PCM WAV Room Impulse Response for MidHall and SlapbackZone", () => {
    const model = newBimModel();
    const lv = model.levels()[0]!;
    const wallTy = model.mint();
    model.addType({ id: wallTy, category: "wall", name: "Hall Wall", parameters: [], values: {} });
    model.addElement({
      id: model.mint(),
      category: "wall",
      typeId: wallTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: -9000 }, end: { x: 24000, y: -9000 } },
      parameters: { height: 10000, thickness: 300 },
    });
    model.addElement({
      id: model.mint(),
      category: "wall",
      typeId: wallTy,
      host: { kind: "level", id: lv.id },
      level: lv.id,
      location: { kind: "line", start: { x: 0, y: 9000 }, end: { x: 24000, y: 9000 } },
      parameters: { height: 10000, thickness: 300 },
    });

    let seq = 1;
    const mid = auralizeTheaterModel(model, () => "au-" + String(seq++), "MidHall", "concert_hall", 22050);
    expect(mid.irDurationSec).toBeGreaterThanOrEqual(0.75);
    expect(mid.earlyTapCount).toBeGreaterThanOrEqual(12);
    expect(mid.wavBytes.length).toBe(44 + mid.irLeft.length * 4);
    expect(String.fromCharCode(mid.wavBytes[0]!, mid.wavBytes[1]!, mid.wavBytes[2]!, mid.wavBytes[3]!)).toBe("RIFF");
    expect(String.fromCharCode(mid.wavBytes[8]!, mid.wavBytes[9]!, mid.wavBytes[10]!, mid.wavBytes[11]!)).toBe("WAVE");

    const slap = auralizeTheaterModel(model, () => "au-" + String(seq++), "SlapbackZone", "drama_theater", 22050);
    expect(slap.wavBytes.length).toBeGreaterThan(44);
  });

  it("synthesizes dry speech, chords, and clap stimuli and handles headless playback safely", () => {
    const speech = synthesizeDrySource("speech", 16000);
    const chords = synthesizeDrySource("chords", 16000);
    const clap = synthesizeDrySource("clap", 16000);
    expect(speech.length).toBeGreaterThan(10000);
    expect(chords.length).toBeGreaterThan(10000);
    expect(clap.length).toBeGreaterThan(1000);
    expect(encodeWavPcm16Stereo(clap, clap, 16000).length).toBe(44 + clap.length * 4);
    expect(playAuralizedPreviewInBrowser(clap, clap, clap, 16000)).toBe(false);
  });
});
