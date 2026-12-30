import { describe, expect, it } from "vitest";
import { newBimModel } from "../state/bimDocumentStore";
import { formatAcousticEchogramCsv, traceTheaterAcoustics } from "./acousticRayTracer";

describe("3D Theater Acoustic Ray-Tracing & ISO 3382-1 Impulse Response", () => {
  it("traces 3D specular/scattered rays and computes EDT, C80, D50, G, and LF80 across audience seats", () => {
    const model = newBimModel();
    let seq = 1;
    const concert = traceTheaterAcoustics(model, () => "ac-" + String(seq++), {
      venuePreset: "concert_hall",
      rayCount: 256,
      maxBounces: 8,
    });
    const cinema = traceTheaterAcoustics(model, () => "ac-" + String(seq++), {
      venuePreset: "cinema",
      rayCount: 256,
      maxBounces: 8,
    });

    expect(concert.seats.length).toBe(12);
    expect(concert.rayEntities.length).toBeGreaterThan(8);
    expect(concert.rayEntities.some((e) => e.type === "solid")).toBe(true);
    expect(concert.seatEntities.length).toBe(24);
    expect(concert.seatEntities.some((e) => e.type === "solid")).toBe(true);
    expect(concert.meanEdtSec).toBeGreaterThan(0.2);
    expect(concert.meanLateralLf80Pct).toBeGreaterThan(5);
    // Cinema has much heavier absorption, yielding higher speech clarity C80 than a reverberant concert hall
    expect(cinema.meanClarityC80Db).toBeGreaterThan(concert.meanClarityC80Db);
    expect(concert.meanClarityC80Db).toBeGreaterThanOrEqual(-12);
    expect(cinema.meanClarityC80Db).toBeLessThanOrEqual(16);
    expect(formatAcousticEchogramCsv(concert)).toContain("seatId,xMm,yMm,zMm,edtSec,clarityC80Db");
  });
});
