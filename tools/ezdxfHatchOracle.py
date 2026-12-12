#!/usr/bin/env python3
"""
An INVENTED drawing for the hatch-region oracle, written and read by ezdxf.

Writes `fixtures/ezdxf-hatch-oracle.dxf` and, beside it,
`fixtures/ezdxf-hatch-oracle.expected.json`: every HATCH's boundary loops as ezdxf
ITSELF flattens them, read back from the written file with its own reader.

Why it exists: `dxfHatchOracle.test.ts` compared Draft's hatch import against ezdxf
on four hatch records cut from real drawings. On 2026-10-10 that extract moved to the
private root (it is a real job's data) and the comparison now runs only where the
root is. This is the same comparison on a drawing nobody owns, so it runs everywhere.

It holds the shapes the real records covered, and the ELLIPSE edges they did not:
1. a POLYLINE path with bulges of both signs;
2. an EDGE path of lines and a counter-clockwise arc;
3. an edge path traversed CLOCKWISE, with a deep and a shallow CLOCKWISE arc — the
   complemented angles of the defect that shipped, where a 4.8 degree arc became the
   355.2 degree one going the other way;
4. an outer boundary with an island;
5. an edge path with an ELLIPSE edge, a half from 0 to 180 degrees;
6. an outer boundary whose island is ONE FULL ellipse edge, rotated 30 degrees, ratio 0.4;
7. a PARTIAL ellipse edge from 30 to 150 degrees, closed by its chord;
8. the same kind of edge traversed CLOCKWISE, on an ellipse rotated 30 degrees, 40 to
   160 degrees, closed through the centre — the complemented angles again;
9. one path MIXING lines, a circular arc and an ellipse edge whose major axis is
   vertical;
10. a non-rational cubic SPLINE edge on LOPSIDED knots, closed by a line;
11. a RATIONAL spline edge — a circle quadrant as NURBS — in a sector;
12. one path MIXING a spline, lines and a circular arc;
13. a spline edge given by FIT POINTS alone, on unequal chords;
14. fit points with both END TANGENTS.

⚠⚠ For the spline hatches the JSON records `splineMisreadings`: the area each wrong
reading would enclose — the control polygon (what the DWG reader did), the knot
domain mirrored, the weights dropped, the fit points joined by chords or put on
uniform parameters, the tangents ignored — so the test can show each is far outside
its bound. A misreading that encloses the same area is one the fixture cannot see,
which is why the knots are lopsided and the chords unequal.

⚠ No PERIODIC spline edge here, because ezdxf cannot witness one: it starts the path
at `spline.point(0)` and approximates over the whole knot vector, outside an unclamped
curve's domain. The test states one by hand against an independent Bézier conversion.

⚠⚠ Hatch 5 alone could not tell an ANGLE from an ellipse PARAMETER: they agree at
0 and 180 degrees. DXF's groups 50/51 on an ellipse edge are angles (ezdxf converts
them with `angle_to_param`), so 7 and 8 sit where the two disagree, and the JSON
records the area the parameter misreading would give, so the test can show the
fixture tells them apart rather than assume it.

⚠ `rawPaths` gives every boundary path as the FILE states it, in radians —
clockwise angles still complemented — because that is what a DWG's §20.4.75 record
holds, and the DWG reader is tested on the same numbers.

⚠ Drawn at x100 — radii of 400 to 1000 units, as a building drawing's are — because
Draft flattens to an ABSOLUTE chord tolerance: at radius 4 its area differs from
ezdxf's by 0.5%, at radius 400 by under 1e-4, which is the bound the test holds.

⚠ The clockwise boundary is traversed clockwise, so each clockwise arc starts where
the previous edge ended, as a drawing program writes it. A clockwise arc placed in a
counter-clockwise boundary chains only if a reader turns it round; ezdxf does, Draft
does not, and that is a malformed boundary rather than a fixture.

    python3 tools/ezdxfHatchOracle.py
"""
import json
import math
import os

import ezdxf
from ezdxf import path as ezpath

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-hatch-oracle.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-hatch-oracle.expected.json")
S = 100.0

doc = ezdxf.new("R2010")
msp = doc.modelspace()

# 1. A polyline path, bulges of both signs (a bulge is tan(sweep / 4)).
h = msp.add_hatch(color=1)
h.set_pattern_fill("ANSI31", scale=50)
h.paths.add_polyline_path(
    [(0, 0, 0), (10 * S, 0, 0.4), (10 * S, 6 * S, 0), (4 * S, 8 * S, -0.3), (0, 6 * S, 0)],
    is_closed=True,
)

# 2. An edge path: lines and a COUNTER-clockwise arc.
h = msp.add_hatch(color=2)
h.set_pattern_fill("ANSI37", scale=50)
e = h.paths.add_edge_path()
e.add_line((20 * S, 0), (30 * S, 0))
e.add_arc((30 * S, 5 * S), radius=5 * S, start_angle=-90, end_angle=90, ccw=True)
e.add_line((30 * S, 10 * S), (20 * S, 10 * S))
e.add_line((20 * S, 10 * S), (20 * S, 0))

# 3. A boundary traversed CLOCKWISE, with two CLOCKWISE arc edges.
h = msp.add_hatch(color=3)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
r = 10.0 * S
half = math.degrees(math.asin(4 * S / r))
cx = 40 * S + r * math.cos(math.radians(half))
# up the left side, (40, 0) -> (40, 8), a shallow arc bowing LEFT
e.add_arc((cx, 4 * S), radius=r, start_angle=180 - half, end_angle=180 + half, ccw=False)
e.add_line((40 * S, 8 * S), (52 * S, 8 * S))
# down the right side, (52, 8) -> (52, 0), a half disc bowing RIGHT
e.add_arc((52 * S, 4 * S), radius=4 * S, start_angle=270, end_angle=90, ccw=False)
e.add_line((52 * S, 0), (40 * S, 0))

# 4. Two paths: an outer boundary and an island inside it.
h = msp.add_hatch(color=4)
h.set_pattern_fill("ANSI31", scale=50)
h.paths.add_polyline_path([(60 * S, 0), (80 * S, 0), (80 * S, 20 * S), (60 * S, 20 * S)], is_closed=True, flags=1)
h.paths.add_polyline_path(
    [(65 * S, 5 * S, 0.5), (75 * S, 5 * S, 0), (75 * S, 15 * S, 0.5), (65 * S, 15 * S, 0)],
    is_closed=True,
    flags=16,
)

# 5. An edge path with an ELLIPSE edge.
h = msp.add_hatch(color=5)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_ellipse((95 * S, 5 * S), major_axis=(8 * S, 0), ratio=0.5, start_angle=0, end_angle=180, ccw=True)
e.add_line((87 * S, 5 * S), (103 * S, 5 * S))


def ray_point(center, major, ratio, angle_deg):
    """The point at a geometric ANGLE from the major axis, by intersecting the ray
    with the ellipse — not through `angle_to_param`, so the intent below does not
    borrow the formula under test."""
    a = math.hypot(*major)
    b = a * ratio
    rot = math.atan2(major[1], major[0])
    t = math.radians(angle_deg)
    rho = 1 / math.sqrt((math.cos(t) / a) ** 2 + (math.sin(t) / b) ** 2)
    x, y = rho * math.cos(t), rho * math.sin(t)
    return (
        center[0] + x * math.cos(rot) - y * math.sin(rot),
        center[1] + x * math.sin(rot) + y * math.cos(rot),
    )


def segment_area(major_len, ratio, a0, a1, sector=False):
    """Area between an elliptic arc from ANGLE a0 to a1 (degrees, CCW) and its chord —
    or, with `sector`, the two radii to the centre: the polar sector, 1/2 * integral of
    rho^2 over the angle, by Simpson's rule, less the triangle with the centre for a
    segment. Independent of any angle-to-parameter formula."""
    a = major_len
    b = a * ratio
    n = 20000
    t0, t1 = math.radians(a0), math.radians(a1)
    h = (t1 - t0) / n
    rho2 = lambda t: 1 / ((math.cos(t) / a) ** 2 + (math.sin(t) / b) ** 2)
    s = rho2(t0) + rho2(t1) + sum((4 if k % 2 else 2) * rho2(t0 + k * h) for k in range(1, n))
    area = s * h / 3 / 2
    return area if sector else area - math.sqrt(rho2(t0) * rho2(t1)) * math.sin(t1 - t0) / 2


def param_misread_area(major_len, ratio, a0, a1, sector=False):
    """What a reader taking the ANGLES as parameters would enclose with the same
    construction: an elliptic segment, or sector, of parameter sweep a1 - a0."""
    d = math.radians(a1 - a0)
    return major_len * major_len * ratio / 2 * (d if sector else d - math.sin(d))


# 6. An outer boundary, and an island that is ONE FULL ellipse edge, rotated.
h = msp.add_hatch(color=6)
h.set_pattern_fill("ANSI31", scale=50)
h.paths.add_polyline_path([(110 * S, 0), (130 * S, 0), (130 * S, 20 * S), (110 * S, 20 * S)], is_closed=True, flags=1)
e = h.paths.add_edge_path(flags=16)
e.add_ellipse(
    (120 * S, 10 * S),
    major_axis=(6 * S * math.cos(math.radians(30)), 6 * S * math.sin(math.radians(30))),
    ratio=0.4,
    start_angle=0,
    end_angle=360,
    ccw=True,
)

# 7. A PARTIAL ellipse edge, 30 -> 150 degrees counter-clockwise, closed by its chord.
C7, M7, R7 = (145 * S, 5 * S), (8 * S, 0), 0.5
h = msp.add_hatch(color=7)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_ellipse(C7, major_axis=M7, ratio=R7, start_angle=30, end_angle=150, ccw=True)
e.add_line(ray_point(C7, M7, R7, 150), ray_point(C7, M7, R7, 30))

# 8. The CLOCKWISE one: rotated 30 degrees, walked from 160 back to 40 degrees, then
# in to the centre and out again — a SECTOR. ezdxf states a clockwise edge by its CCW
# angles and `ccw=False`; the file then holds 360 - 160 and 360 - 40, swapped.
# ⚠ Not closed by its chord: on this ellipse the chord is the DIAGONAL of the loop's
# own bounding box, so the region test's grid put 120 sample points exactly ON the
# boundary and 107 of them fell to rounding — a fixture defect, measured.
C8 = (165 * S, 5 * S)
M8 = (8 * S * math.cos(math.radians(30)), 8 * S * math.sin(math.radians(30)))
R8 = 0.5
h = msp.add_hatch(color=1)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_ellipse(C8, major_axis=M8, ratio=R8, start_angle=40, end_angle=160, ccw=False)
e.add_line(ray_point(C8, M8, R8, 40), C8)
e.add_line(C8, ray_point(C8, M8, R8, 160))

# 9. One path MIXING all three: a 10 x 10 square whose right side is a half disc
# (an arc edge) and whose left side is a half ellipse on a VERTICAL major axis.
h = msp.add_hatch(color=2)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_line((180 * S, 0), (190 * S, 0))
e.add_arc((190 * S, 5 * S), radius=5 * S, start_angle=-90, end_angle=90, ccw=True)
e.add_line((190 * S, 10 * S), (180 * S, 10 * S))
e.add_ellipse((180 * S, 5 * S), major_axis=(0, 5 * S), ratio=0.6, start_angle=0, end_angle=180, ccw=True)

# 10. A NON-RATIONAL cubic SPLINE edge closed by a line: an arch over a base. The
# interior knots 1 and 1.5 on [0, 4] are deliberately LOPSIDED — mirrored they are
# 2.5 and 3, a different curve — so a reader that flips the knot domain is caught.
# ⚠ Uniform or symmetric knots would make that misreading invisible.
SPL10 = dict(
    control_points=[(210 * S, 0), (212 * S, 4 * S), (208 * S, 9 * S), (203 * S, 7 * S), (199 * S, 3 * S), (200 * S, 0)],
    knot_values=[0, 0, 0, 0, 1, 1.5, 4, 4, 4, 4],
    degree=3,
)
h = msp.add_hatch(color=3)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_line((200 * S, 0), (210 * S, 0))
e.add_spline(**SPL10)

# 11. A RATIONAL spline edge: a circle QUADRANT as the NURBS every CAD program writes
# for one — degree 2, weights 1, sqrt(2)/2, 1 — in a sector closed through the centre.
# Its area is pi R^2 / 4 exactly, so this one needs no integral at all.
C11, R11 = (220 * S, 0), 8 * S
SPL11 = dict(
    control_points=[(C11[0] + R11, 0), (C11[0] + R11, R11), (C11[0], R11)],
    knot_values=[0, 0, 0, 1, 1, 1],
    weights=[1, math.sqrt(2) / 2, 1],
    degree=2,
)
h = msp.add_hatch(color=4)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_line(C11, (C11[0] + R11, 0))
e.add_spline(**SPL11)
e.add_line((C11[0], R11), C11)

# 12. One path MIXING a spline, lines and a circular arc: a 10 x 10 square whose right
# side is a half disc and whose top is a cubic spline bulging upward.
SPL12 = dict(
    control_points=[(250 * S, 10 * S), (248 * S, 18 * S), (245 * S, 8 * S), (241 * S, 19 * S), (240 * S, 10 * S)],
    knot_values=[0, 0, 0, 0, 0.8, 1, 1, 1, 1],
    degree=3,
)
h = msp.add_hatch(color=5)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_line((240 * S, 0), (250 * S, 0))
e.add_arc((250 * S, 5 * S), radius=5 * S, start_angle=-90, end_angle=90, ccw=True)
e.add_spline(**SPL12)
e.add_line((240 * S, 10 * S), (240 * S, 0))

# 13. A spline edge given by FIT POINTS ONLY, no control net. ⚠ ezdxf writes it with
# no control points and a knot vector of its own invention ([0,0,0,0,-3,-3,-3,-3]),
# and reads it back through `fit_points_to_cad_cv`: degree 3, CHORD-length parameters,
# zero curvature at the ends. The chords are deliberately UNEQUAL, so the same strip on
# UNIFORM parameters — §5.8's spline — is a different curve.
FIT13 = [(272 * S, 0), (271.5 * S, 2 * S), (266 * S, 7 * S), (263 * S, 6 * S), (260 * S, 0)]
h = msp.add_hatch(color=6)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_line((260 * S, 0), (272 * S, 0))
e.add_spline(fit_points=FIT13)

# 14. FIT POINTS with both END TANGENTS (12/22, 13/23): the ends are then held, the
# derivative's length the total chord length — ezdxf's `estimate_end_tangent_magnitude`.
FIT14 = [(292 * S, 0), (290 * S, 5 * S), (285 * S, 6 * S), (280 * S, 0)]
TAN14 = ((1, 1), (-0.2, -1))
h = msp.add_hatch(color=7)
h.set_pattern_fill("ANSI31", scale=50)
e = h.paths.add_edge_path()
e.add_line((280 * S, 0), (292 * S, 0))
e.add_spline(fit_points=FIT14, start_tangent=TAN14[0], end_tangent=TAN14[1])

doc.saveas(DXF)

# Read back with ezdxf's own reader and flatten every boundary path the way it does.
back = ezdxf.readfile(DXF)
out = []
for hatch in back.modelspace().query("HATCH"):
    loops = []
    for bp in hatch.paths:
        p = ezpath.from_hatch_boundary_path(bp)
        pts = [(round(v.x, 6), round(v.y, 6)) for v in p.flattening(distance=0.1)]
        if len(pts) > 1 and pts[0] == pts[-1]:
            pts = pts[:-1]
        loops.append(pts)
    out.append({"handle": hatch.dxf.handle, "pattern": hatch.dxf.pattern_name, "loops": loops})


def raw_path(bp):
    """One boundary path as the FILE states it — the values a DWG record holds too.
    ⚠ ezdxf turns a clockwise edge round when it LOADS (`ArcEdge.load_tags`), so the
    stored angles are recovered with the rule its writer applies (`export_dxf`)."""
    if type(bp).__name__ == "PolylinePath":
        return {
            "polyline": [[round(x, 9), round(y, 9), round(b, 9)] for x, y, b in bp.vertices],
            "closed": bool(bp.is_closed),
        }
    edges = []
    for edge in bp.edges:
        kind = type(edge).__name__
        if kind == "LineEdge":
            edges.append({"kind": "line", "a": list(edge.start), "b": list(edge.end)})
            continue
        if kind == "SplineEdge":
            # ⚠ The fields of a §20.4.75 spline segment; a tangent not given is the
            # ZERO pair, which is what a DWG record holds in its place.
            pair = lambda v: [float(v[0]), float(v[1])] if v else [0.0, 0.0]
            edges.append({
                "kind": "spline",
                "degree": int(edge.degree),
                "rational": bool(edge.rational),
                "periodic": bool(edge.periodic),
                "knots": [float(k) for k in edge.knot_values],
                "controls": [pair(p) for p in edge.control_points],
                "weights": [float(w) for w in edge.weights],
                "fitPoints": [pair(p) for p in edge.fit_points],
                "startTangent": pair(edge.start_tangent),
                "endTangent": pair(edge.end_tangent),
            })
            continue
        s, t = (edge.start_angle, edge.end_angle) if edge.ccw else (360.0 - edge.end_angle, 360.0 - edge.start_angle)
        common = {"start": math.radians(s), "end": math.radians(t), "ccw": bool(edge.ccw), "center": list(edge.center)}
        if kind == "ArcEdge":
            edges.append({"kind": "arc", "radius": edge.radius, **common})
        elif kind == "EllipseEdge":
            edges.append({"kind": "ellipse", "major": list(edge.major_axis), "ratio": edge.ratio, **common})
        else:
            raise SystemExit(f"no raw form for {kind}")
    return {"edges": edges}


for hatch, entry in zip(back.modelspace().query("HATCH"), out):
    entry["rawPaths"] = [raw_path(bp) for bp in hatch.paths]


# ⚠ The regions are the ones intended, checked by area rather than assumed: a rectangle
# plus a half disc (hatch 2), a rectangle, a half disc and a circular segment (hatch 3),
# a half ellipse (hatch 5), a rectangle and a full ellipse (6), an elliptic segment and
# sector (7 and 8, by a polar integral that never converts an angle to a parameter), and a
# square with a half disc and a half ellipse (9). This checks INTENT, so 1e-3 is
# enough to tell a wrong shape.
def _area(loop):
    return abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(loop, loop[1:] + loop[:1]))) / 2


_seg = r * r / 2 * (math.radians(2 * half) - math.sin(math.radians(2 * half)))
for i, k, want in [
    (1, 0, (100 + math.pi * 25 / 2) * S * S),
    (2, 0, 96 * S * S + math.pi * 16 * S * S / 2 + _seg),
    (4, 0, math.pi * 8 * 4 / 2 * S * S),
    (5, 0, 400 * S * S),
    (5, 1, math.pi * 6 * 2.4 * S * S),
    (6, 0, segment_area(8 * S, R7, 30, 150)),
    (7, 0, segment_area(8 * S, R8, 40, 160, sector=True)),
    (8, 0, (100 + math.pi * 25 / 2 + math.pi * 5 * 3 / 2) * S * S),
]:
    got = _area(out[i]["loops"][k])
    assert abs(got - want) / want < 1e-3, f"hatch {i + 1} loop {k} encloses {got}, not the intended {want}"
    # ⚠ Recorded only for the hatches with an ELLIPSE edge — what the test compares
    # Draft against beside ezdxf's own loops.
    if any(e.get("kind") == "ellipse" for p in out[i]["rawPaths"] for e in p.get("edges", [])):
        out[i].setdefault("intendedAreas", {})[str(k)] = want

out[6]["angleAsParameterArea"] = param_misread_area(8 * S, R7, 30, 150)
out[7]["angleAsParameterArea"] = param_misread_area(8 * S, R8, 40, 160, sector=True)


# ---- The SPLINE hatches (10 to 14): intended areas, and the misreadings' areas. ----
#
# ⚠ Intended areas by GREEN'S THEOREM, half the integral of x dy - y dx round the
# boundary, not from any flattening: Gauss-Legendre on each knot span of a polynomial
# spline is exact (the integrand is a polynomial of degree 2p - 1), and hatch 11's
# quadrant is pi R^2 / 4 outright. The curve is ezdxf's BSpline — or, for fit points,
# ezdxf's `fit_points_to_cad_cv`, which is the CONVENTION being tested, stated by
# the one implementation to hand.
GAUSS_X, GAUSS_W = __import__("numpy").polynomial.legendre.leggauss(12)


def spline_of(edge, knots=None, weights=True):
    """ezdxf's curve for a read-back SplineEdge — optionally with its knots replaced
    or its weights dropped, which is how the misreadings below are built."""
    if not edge.control_points:
        tangents = (edge.start_tangent, edge.end_tangent) if edge.start_tangent and edge.end_tangent else None
        return ezdxf.math.fit_points_to_cad_cv(edge.fit_points, tangents=tangents)
    return ezdxf.math.BSpline(
        edge.control_points,
        order=edge.degree + 1,
        knots=knots if knots is not None else edge.knot_values,
        weights=(edge.weights or None) if weights else None,
    )


def green_spline(bs):
    """Half the integral of x dy - y dx along a POLYNOMIAL B-spline, span by span."""
    knots = list(bs.knots())
    total = 0.0
    for a, b in zip(knots, knots[1:]):
        if b <= a:
            continue
        for x, w in zip(GAUSS_X, GAUSS_W):
            u = (a + b) / 2 + (b - a) / 2 * x
            p, d = bs.derivative(u, n=1)
            total += w * (b - a) / 2 * (p.x * d.y - p.y * d.x)
    return total / 2


def green_edge(edge):
    kind = type(edge).__name__
    if kind == "LineEdge":
        return (edge.start[0] * edge.end[1] - edge.end[0] * edge.start[1]) / 2
    if kind == "ArcEdge":
        assert edge.ccw
        (cx, cy), r = edge.center, edge.radius
        a0, a1 = math.radians(edge.start_angle), math.radians(edge.end_angle)
        a1 += 2 * math.pi if a1 <= a0 else 0
        # half the integral of (c + r u) x (r u') over the sweep
        return (r * r * (a1 - a0) + cx * r * (math.sin(a1) - math.sin(a0)) - cy * r * (math.cos(a1) - math.cos(a0))) / 2
    assert kind == "SplineEdge" and not edge.weights, kind
    return green_spline(spline_of(edge))


def dense(edge, spline):
    """A boundary edge as many points, the spline one as `spline(edge)` gives it."""
    kind = type(edge).__name__
    if kind == "LineEdge":
        return [tuple(edge.start)[:2], tuple(edge.end)[:2]]
    if kind == "ArcEdge":
        (cx, cy), r = edge.center, edge.radius
        a0, a1 = edge.start_angle, edge.end_angle
        a1 += 360 if a1 <= a0 else 0
        return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * k / 4000)),
                 cy + r * math.sin(math.radians(a0 + (a1 - a0) * k / 4000))) for k in range(4001)]
    return spline(edge)


def misread_area(hatch, spline):
    """The area of the hatch's FIRST loop with every spline edge read as `spline` reads it."""
    pts = [p for edge in hatch.paths[0].edges for p in dense(edge, spline)]
    return _area(pts)


def curve(bs):
    return [(v.x, v.y) for v in bs.approximate(20000)]


def mirrored(edge):
    lo, hi = edge.knot_values[edge.degree], edge.knot_values[-edge.degree - 1]
    return [lo + hi - k for k in reversed(edge.knot_values)]


def uniform_natural(points):
    """§5.8's reading of fit points: the C2 cubic with zero end curvature on UNIFORM
    parameters — Draft's `splineSpans`, re-derived here for the margin only."""
    n = len(points) - 1
    import numpy as np
    A = np.zeros((n + 1, n + 1))
    for i in range(1, n):
        A[i, i - 1:i + 2] = [1, 4, 1]
    A[0, :2] = [2, 1]
    A[n, n - 1:] = [1, 2]
    P = np.array(points)
    d = np.zeros_like(P)
    d[1:n] = 3 * (P[2:] - P[:-2])
    d[0] = 3 * (P[1] - P[0])
    d[n] = 3 * (P[n] - P[n - 1])
    m = np.linalg.solve(A, d)
    out = []
    for i in range(n):
        b = [P[i], P[i] + m[i] / 3, P[i + 1] - m[i + 1] / 3, P[i + 1]]
        for k in range(2000):
            t = k / 2000
            s = 1 - t
            q = s ** 3 * b[0] + 3 * s * s * t * b[1] + 3 * s * t * t * b[2] + t ** 3 * b[3]
            out.append((q[0], q[1]))
    out.append(tuple(P[n]))
    return out


hatches = list(back.modelspace().query("HATCH"))
for i in range(9, 14):
    edges = hatches[i].paths[0].edges
    entry = out[i]
    if i == 10:
        intended = math.pi * R11 * R11 / 4
    else:
        intended = abs(sum(green_edge(e) for e in edges))
    entry["intendedAreas"] = {"0": intended}
    got = _area(entry["loops"][0])
    assert abs(got - intended) / intended < 1e-3, f"hatch {i + 1} encloses {got}, not the intended {intended}"
    # ⚠⚠ THE MARGINS: what each misreading of a spline edge would enclose, so the test
    # can show the fixture TELLS THEM APART from the curve rather than assume it.
    misreadings = {}
    if any(e.control_points for e in edges if type(e).__name__ == "SplineEdge"):
        # the reading this fixes on the DWG route: the control points as vertices
        misreadings["controlPolygon"] = misread_area(hatches[i], lambda e: [(p.x, p.y) for p in e.control_points])
    else:
        # fit points joined by chords, and §5.8's uniform-parameter strip through them
        misreadings["fitPolygon"] = misread_area(hatches[i], lambda e: [(p.x, p.y) for p in e.fit_points])
        if i == 12:
            misreadings["uniformParameters"] = misread_area(hatches[i], lambda e: uniform_natural([(p.x, p.y) for p in e.fit_points]))
        if i == 13:
            # the tangents IGNORED: the unheld strip through the same points
            misreadings["tangentsIgnored"] = misread_area(
                hatches[i], lambda e: curve(ezdxf.math.fit_points_to_cad_cv(e.fit_points)))
    if i in (9, 11):
        misreadings["mirroredKnots"] = misread_area(hatches[i], lambda e: curve(spline_of(e, knots=mirrored(e))))
    if i == 10:
        misreadings["weightsDropped"] = misread_area(hatches[i], lambda e: curve(spline_of(e, weights=False)))
    entry["splineMisreadings"] = misreadings
    for name, wrong in misreadings.items():
        print(f"hatch {i + 1}: {name} is {abs(wrong - intended) / intended:.4%} off")

with open(JSON, "w") as f:
    json.dump({"ezdxf": ezdxf.__version__, "hatches": out}, f, indent=1)
    f.write("\n")
print(f"wrote {len(out)} hatches to {os.path.relpath(DXF)} and {os.path.relpath(JSON)}")
