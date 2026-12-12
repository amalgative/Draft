/**
 * **ezdxf 1.4.4's two-line and three-point ANGULAR dimensions, as it wrote them**
 * — the records `dxfDimensionAngles.test.ts` lifted on 2026-10-18 (its header
 * says how each was built), moved here VERBATIM on 0.6.7 so the DWG reader's
 * test can read the same records without copying them.
 *
 * ⚠⚠ Each `record` is the DXF group list ezdxf wrote; each `ezdxf` is ezdxf's
 * own reading of it — `get_measurement()` in DEGREES, and for an angular one
 * the centre and radius of the arc its renderer drew (`arc`). Neither is
 * Draft's. ⚠ ezdxf measures a two-line angular from the first line's
 * direction to the second's and ignores the arc point, so for an arc point in
 * another quadrant (`twoLineOpposite`, `twoLineAdjacent`) its `measurement` is
 * NOT the truth; see `dxfDimensionAngles.test.ts`.
 *
 * ⚠ Each record is keyed `name`, not `label`: these are not text a drafter
 * reads, and `renderedFieldsHaveKeys.test.ts` scans every `label:` outside a test.
 */

export type EzdxfAngularReading = {
  type: number;
  p10: number[] | null;
  p13: number[] | null;
  p14: number[] | null;
  p15: number[] | null;
  p16: number[] | null;
  angle: number | null;
  text: string | null;
  measurement: number;
  /** The centre and radius of the arc ezdxf's renderer drew. */
  arc: number[] | null;
};

export const EZDXF_ANGULAR_RECORDS: { name: string; record: [number, string][]; ezdxf: EzdxfAngularReading }[] = [
  {
    name: "twoLine45",
    record: [[5, "12F"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D12"], [3, "EZ_CURVED"], [10, "110.0"], [20, "10.0"], [30, "0.0"], [11, "91.52869735432111"], [21, "-3.5089284468072797"], [31, "0.0"], [70, "34"], [71, "5"], [1, "<>"], [100, "AcDb2LineAngularDimension"], [13, "100.0"], [23, "0.0"], [33, "0.0"], [14, "120.0"], [24, "0.0"], [34, "0.0"], [15, "100.0"], [25, "0.0"], [35, "0.0"], [16, "108.0"], [26, "4.0"], [36, "0.0"]],
    ezdxf: { type: 34, p10: [110.0, 10.0], p13: [100.0, 0.0], p14: [120.0, 0.0], p15: [100.0, 0.0], p16: [108.0, 4.0], angle: null, text: "<>", measurement: 45.0, arc: [100.0, 0.0, 8.94427190999916] },
  },
  {
    name: "twoLineVirtual60",
    record: [[5, "140"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D13"], [3, "EZ_CURVED"], [10, "10.0"], [20, "17.320508075688775"], [30, "0.0"], [11, "-18.9298497110467"], [21, "-10.929153826391964"], [31, "0.0"], [70, "34"], [71, "5"], [1, "<>"], [100, "AcDb2LineAngularDimension"], [13, "5.0"], [23, "0.0"], [33, "0.0"], [14, "30.0"], [24, "0.0"], [34, "0.0"], [15, "2.5"], [25, "4.330127018922193"], [35, "0.0"], [16, "18.0"], [26, "12.0"], [36, "0.0"]],
    ezdxf: { type: 34, p10: [10.0, 17.320508075688775], p13: [5.0, 0.0], p14: [30.0, 0.0], p15: [2.5, 4.330127018922193], p16: [18.0, 12.0], angle: null, text: "<>", measurement: 60.00000000000001, arc: [0.0, 0.0, 21.633307652783937] },
  },
  {
    name: "twoLineOpposite",
    record: [[5, "151"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D14"], [3, "EZ_CURVED"], [10, "110.0"], [20, "10.0"], [30, "0.0"], [11, "91.52869735432111"], [21, "-3.5089284468072797"], [31, "0.0"], [70, "34"], [71, "5"], [1, "<>"], [100, "AcDb2LineAngularDimension"], [13, "100.0"], [23, "0.0"], [33, "0.0"], [14, "120.0"], [24, "0.0"], [34, "0.0"], [15, "100.0"], [25, "0.0"], [35, "0.0"], [16, "92.0"], [26, "-4.0"], [36, "0.0"]],
    ezdxf: { type: 34, p10: [110.0, 10.0], p13: [100.0, 0.0], p14: [120.0, 0.0], p15: [100.0, 0.0], p16: [92.0, -4.0], angle: null, text: "<>", measurement: 45.0, arc: [100.0, 0.0, 8.94427190999916] },
  },
  {
    name: "twoLineAdjacent",
    record: [[5, "162"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D15"], [3, "EZ_CURVED"], [10, "110.0"], [20, "10.0"], [30, "0.0"], [11, "93.59455479203707"], [21, "-2.653222278175996"], [31, "0.0"], [70, "34"], [71, "5"], [1, "<>"], [100, "AcDb2LineAngularDimension"], [13, "100.0"], [23, "0.0"], [33, "0.0"], [14, "120.0"], [24, "0.0"], [34, "0.0"], [15, "100.0"], [25, "0.0"], [35, "0.0"], [16, "97.0"], [26, "6.0"], [36, "0.0"]],
    ezdxf: { type: 34, p10: [110.0, 10.0], p13: [100.0, 0.0], p14: [120.0, 0.0], p15: [100.0, 0.0], p16: [97.0, 6.0], angle: null, text: "<>", measurement: 45.0, arc: [100.0, 0.0, 6.708203932499369] },
  },
  {
    name: "twoLineReversedText",
    record: [[5, "173"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D16"], [3, "EZ_CURVED"], [10, "100.0"], [20, "0.0"], [30, "0.0"], [11, "91.52869735432111"], [21, "-3.5089284468072797"], [31, "0.0"], [70, "34"], [71, "5"], [1, "<> DEG"], [100, "AcDb2LineAngularDimension"], [13, "120.0"], [23, "0.0"], [33, "0.0"], [14, "100.0"], [24, "0.0"], [34, "0.0"], [15, "110.0"], [25, "10.0"], [35, "0.0"], [16, "108.0"], [26, "4.0"], [36, "0.0"]],
    ezdxf: { type: 34, p10: [100.0, 0.0], p13: [120.0, 0.0], p14: [100.0, 0.0], p15: [110.0, 10.0], p16: [108.0, 4.0], angle: null, text: "<> DEG", measurement: 45.0, arc: [100.0, 0.0, 8.94427190999916] },
  },
  {
    name: "threePoint120",
    record: [[5, "184"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D17"], [3, "EZ_CURVED"], [10, "305.0"], [20, "8.0"], [30, "0.0"], [11, "304.8294905660283"], [21, "8.364923035035593"], [31, "0.0"], [70, "37"], [71, "5"], [1, "<>"], [100, "AcDb3PointAngularDimension"], [13, "310.0"], [23, "0.0"], [33, "0.0"], [14, "295.0"], [24, "8.660254037844387"], [34, "0.0"], [15, "300.0"], [25, "0.0"], [35, "0.0"], [16, "0.0"], [26, "0.0"], [36, "0.0"]],
    ezdxf: { type: 37, p10: [305.0, 8.0], p13: [310.0, 0.0], p14: [295.0, 8.660254037844387], p15: [300.0, 0.0], p16: [0.0, 0.0], angle: null, text: "<>", measurement: 119.99999999999999, arc: [300.0, 0.0, 9.433981132056603] },
  },
  {
    name: "threePoint45Text",
    record: [[5, "194"], [330, "17"], [100, "AcDbEntity"], [8, "0"], [100, "AcDbDimension"], [2, "*D18"], [3, "EZ_CURVED"], [10, "406.0"], [20, "3.0"], [30, "0.0"], [11, "406.40544520796294"], [21, "2.653222278175997"], [31, "0.0"], [70, "37"], [71, "5"], [1, "CHECK"], [100, "AcDb3PointAngularDimension"], [13, "410.0"], [23, "0.0"], [33, "0.0"], [14, "407.0710678118655"], [24, "7.0710678118654755"], [34, "0.0"], [15, "400.0"], [25, "0.0"], [35, "0.0"], [16, "0.0"], [26, "0.0"], [36, "0.0"]],
    ezdxf: { type: 37, p10: [406.0, 3.0], p13: [410.0, 0.0], p14: [407.0710678118655, 7.0710678118654755], p15: [400.0, 0.0], p16: [0.0, 0.0], angle: null, text: "CHECK", measurement: 45.0, arc: [400.0, 0.0, 6.708203932499369] },
  },
];
