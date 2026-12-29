/**
 * Pure, dependency-free Flat Linear BVH builder and ray intersector for both
 * the WebGL2 GPU path tracer (packed 2 RGBA32F texels per node) and the CPU
 * fallback path tracer.
 *
 * Node layout (8 floats per node):
 *   texel 0: [minX, minY, minZ, leftChildOrFirstTri]
 *   texel 1: [maxX, maxY, maxZ, triCount]
 *
 * When `triCount === 0`, the node is an interior node whose children sit at
 * `leftChildOrFirstTri` and `leftChildOrFirstTri + 1`.
 * When `triCount > 0`, the node is a leaf referencing triangles
 * `triOrder[leftChildOrFirstTri .. leftChildOrFirstTri + triCount)`.
 */

export const BVH_NODE_STRIDE = 8;
const SAH_BINS = 8;

export interface FlatBvh {
  readonly nodes: Float32Array;
  readonly triOrder: Uint32Array;
  readonly nodeCount: number;
  readonly triCount: number;
  readonly maxDepth: number;
}

export interface BvhRayHit {
  readonly t: number;
  readonly triIndex: number;
  readonly u: number;
  readonly v: number;
}

interface BuildEntry {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
}

function surfaceArea(
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
): number {
  const dx = Math.max(0, maxX - minX);
  const dy = Math.max(0, maxY - minY);
  const dz = Math.max(0, maxZ - minZ);
  return dx * dy + dy * dz + dz * dx;
}

/** Build a compact binned-SAH flat BVH over indexed triangle geometry. */
export function buildFlatBvh(
  positions: Float32Array,
  indices: Uint32Array,
  maxLeafTris = 4,
): FlatBvh {
  const triCount = Math.floor(indices.length / 3);
  if (triCount === 0) {
    return {
      nodes: new Float32Array(0),
      triOrder: new Uint32Array(0),
      nodeCount: 0,
      triCount: 0,
      maxDepth: 0,
    };
  }

  const triOrder = new Uint32Array(triCount);
  const triMinX = new Float32Array(triCount);
  const triMinY = new Float32Array(triCount);
  const triMinZ = new Float32Array(triCount);
  const triMaxX = new Float32Array(triCount);
  const triMaxY = new Float32Array(triCount);
  const triMaxZ = new Float32Array(triCount);
  const triCx = new Float32Array(triCount);
  const triCy = new Float32Array(triCount);
  const triCz = new Float32Array(triCount);

  for (let t = 0; t < triCount; t++) {
    triOrder[t] = t;
    const i0 = indices[t * 3]! * 3;
    const i1 = indices[t * 3 + 1]! * 3;
    const i2 = indices[t * 3 + 2]! * 3;
    const x0 = positions[i0]!;
    const y0 = positions[i0 + 1]!;
    const z0 = positions[i0 + 2]!;
    const x1 = positions[i1]!;
    const y1 = positions[i1 + 1]!;
    const z1 = positions[i1 + 2]!;
    const x2 = positions[i2]!;
    const y2 = positions[i2 + 1]!;
    const z2 = positions[i2 + 2]!;

    const mnX = Math.min(x0, x1, x2);
    const mnY = Math.min(y0, y1, y2);
    const mnZ = Math.min(z0, z1, z2);
    const mxX = Math.max(x0, x1, x2);
    const mxY = Math.max(y0, y1, y2);
    const mxZ = Math.max(z0, z1, z2);

    triMinX[t] = mnX;
    triMinY[t] = mnY;
    triMinZ[t] = mnZ;
    triMaxX[t] = mxX;
    triMaxY[t] = mxY;
    triMaxZ[t] = mxZ;
    triCx[t] = (mnX + mxX) * 0.5;
    triCy[t] = (mnY + mxY) * 0.5;
    triCz[t] = (mnZ + mxZ) * 0.5;
  }

  // Upper bound for binary tree nodes is 2 * triCount.
  let nodeCap = Math.max(16, triCount * 2);
  let nodes = new Float32Array(nodeCap * BVH_NODE_STRIDE);
  let nodeCount = 1; // Reserve root at index 0.
  let maxDepth = 0;

  const ensureNodes = (needed: number) => {
    if (needed <= nodeCap) return;
    while (nodeCap < needed) nodeCap *= 2;
    const next = new Float32Array(nodeCap * BVH_NODE_STRIDE);
    next.set(nodes);
    nodes = next;
  };

  const boundsOfRange = (start: number, count: number): BuildEntry => {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMinZ = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    let cMaxZ = -Infinity;
    for (let i = start; i < start + count; i++) {
      const t = triOrder[i]!;
      if (triMinX[t]! < minX) minX = triMinX[t]!;
      if (triMinY[t]! < minY) minY = triMinY[t]!;
      if (triMinZ[t]! < minZ) minZ = triMinZ[t]!;
      if (triMaxX[t]! > maxX) maxX = triMaxX[t]!;
      if (triMaxY[t]! > maxY) maxY = triMaxY[t]!;
      if (triMaxZ[t]! > maxZ) maxZ = triMaxZ[t]!;
      if (triCx[t]! < cMinX) cMinX = triCx[t]!;
      if (triCy[t]! < cMinY) cMinY = triCy[t]!;
      if (triCz[t]! < cMinZ) cMinZ = triCz[t]!;
      if (triCx[t]! > cMaxX) cMaxX = triCx[t]!;
      if (triCy[t]! > cMaxY) cMaxY = triCy[t]!;
      if (triCz[t]! > cMaxZ) cMaxZ = triCz[t]!;
    }
    return {
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      cx: cMaxX - cMinX,
      cy: cMaxY - cMinY,
      cz: cMaxZ - cMinZ,
    };
  };

  // Reusable bin arrays for SAH evaluation.
  const binCount = new Int32Array(SAH_BINS);
  const binMinX = new Float32Array(SAH_BINS);
  const binMinY = new Float32Array(SAH_BINS);
  const binMinZ = new Float32Array(SAH_BINS);
  const binMaxX = new Float32Array(SAH_BINS);
  const binMaxY = new Float32Array(SAH_BINS);
  const binMaxZ = new Float32Array(SAH_BINS);
  const leftArea = new Float32Array(SAH_BINS - 1);
  const leftCount = new Int32Array(SAH_BINS - 1);
  const rightArea = new Float32Array(SAH_BINS - 1);
  const rightCount = new Int32Array(SAH_BINS - 1);

  const axisVal = (t: number, axis: 0 | 1 | 2): number =>
    axis === 0 ? triCx[t]! : axis === 1 ? triCy[t]! : triCz[t]!;

  const partition = (start: number, count: number, axis: 0 | 1 | 2, splitPos: number): number => {
    let i = start;
    let j = start + count - 1;
    while (i <= j) {
      const ti = triOrder[i]!;
      if (axisVal(ti, axis) < splitPos) {
        i++;
      } else {
        triOrder[i] = triOrder[j]!;
        triOrder[j] = ti;
        j--;
      }
    }
    return i - start;
  };

  interface WorkItem {
    nodeIdx: number;
    start: number;
    count: number;
    depth: number;
  }

  const stack: WorkItem[] = [{ nodeIdx: 0, start: 0, count: triCount, depth: 0 }];

  while (stack.length > 0) {
    const item = stack.pop()!;
    const { nodeIdx, start, count, depth } = item;
    if (depth > maxDepth) maxDepth = depth;
    const b = boundsOfRange(start, count);
    const base = nodeIdx * BVH_NODE_STRIDE;
    nodes[base] = b.minX;
    nodes[base + 1] = b.minY;
    nodes[base + 2] = b.minZ;
    nodes[base + 4] = b.maxX;
    nodes[base + 5] = b.maxY;
    nodes[base + 6] = b.maxZ;

    if (count <= maxLeafTris || depth >= 60) {
      nodes[base + 3] = start;
      nodes[base + 7] = count;
      continue;
    }

    // Choose split via 8-bin SAH across all 3 axes.
    const parentArea = surfaceArea(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
    let bestCost = Infinity;
    let bestAxis: 0 | 1 | 2 = 0;
    let bestSplit = 0;

    for (let axis = 0 as 0 | 1 | 2; axis < 3; axis = (axis + 1) as 0 | 1 | 2) {
      const extent = axis === 0 ? b.cx : axis === 1 ? b.cy : b.cz;
      if (extent <= 1e-7) continue;

      let cMin = Infinity;
      let cMax = -Infinity;
      for (let i = start; i < start + count; i++) {
        const v = axisVal(triOrder[i]!, axis);
        if (v < cMin) cMin = v;
        if (v > cMax) cMax = v;
      }
      const scale = SAH_BINS / Math.max(1e-7, cMax - cMin);

      for (let k = 0; k < SAH_BINS; k++) {
        binCount[k] = 0;
        binMinX[k] = Infinity;
        binMinY[k] = Infinity;
        binMinZ[k] = Infinity;
        binMaxX[k] = -Infinity;
        binMaxY[k] = -Infinity;
        binMaxZ[k] = -Infinity;
      }

      for (let i = start; i < start + count; i++) {
        const t = triOrder[i]!;
        let k = Math.floor((axisVal(t, axis) - cMin) * scale);
        if (k < 0) k = 0;
        else if (k >= SAH_BINS) k = SAH_BINS - 1;
        binCount[k]!++;
        if (triMinX[t]! < binMinX[k]!) binMinX[k] = triMinX[t]!;
        if (triMinY[t]! < binMinY[k]!) binMinY[k] = triMinY[t]!;
        if (triMinZ[t]! < binMinZ[k]!) binMinZ[k] = triMinZ[t]!;
        if (triMaxX[t]! > binMaxX[k]!) binMaxX[k] = triMaxX[t]!;
        if (triMaxY[t]! > binMaxY[k]!) binMaxY[k] = triMaxY[t]!;
        if (triMaxZ[t]! > binMaxZ[k]!) binMaxZ[k] = triMaxZ[t]!;
      }

      let lMinX = Infinity;
      let lMinY = Infinity;
      let lMinZ = Infinity;
      let lMaxX = -Infinity;
      let lMaxY = -Infinity;
      let lMaxZ = -Infinity;
      let lCnt = 0;
      for (let k = 0; k < SAH_BINS - 1; k++) {
        if (binCount[k]! > 0) {
          lCnt += binCount[k]!;
          if (binMinX[k]! < lMinX) lMinX = binMinX[k]!;
          if (binMinY[k]! < lMinY) lMinY = binMinY[k]!;
          if (binMinZ[k]! < lMinZ) lMinZ = binMinZ[k]!;
          if (binMaxX[k]! > lMaxX) lMaxX = binMaxX[k]!;
          if (binMaxY[k]! > lMaxY) lMaxY = binMaxY[k]!;
          if (binMaxZ[k]! > lMaxZ) lMaxZ = binMaxZ[k]!;
        }
        leftCount[k] = lCnt;
        leftArea[k] = lCnt > 0 ? surfaceArea(lMinX, lMinY, lMinZ, lMaxX, lMaxY, lMaxZ) : 0;
      }

      let rMinX = Infinity;
      let rMinY = Infinity;
      let rMinZ = Infinity;
      let rMaxX = -Infinity;
      let rMaxY = -Infinity;
      let rMaxZ = -Infinity;
      let rCnt = 0;
      for (let k = SAH_BINS - 1; k > 0; k--) {
        if (binCount[k]! > 0) {
          rCnt += binCount[k]!;
          if (binMinX[k]! < rMinX) rMinX = binMinX[k]!;
          if (binMinY[k]! < rMinY) rMinY = binMinY[k]!;
          if (binMinZ[k]! < rMinZ) rMinZ = binMinZ[k]!;
          if (binMaxX[k]! > rMaxX) rMaxX = binMaxX[k]!;
          if (binMaxY[k]! > rMaxY) rMaxY = binMaxY[k]!;
          if (binMaxZ[k]! > rMaxZ) rMaxZ = binMaxZ[k]!;
        }
        rightCount[k - 1] = rCnt;
        rightArea[k - 1] = rCnt > 0 ? surfaceArea(rMinX, rMinY, rMinZ, rMaxX, rMaxY, rMaxZ) : 0;
      }

      const binStep = (cMax - cMin) / SAH_BINS;
      for (let k = 0; k < SAH_BINS - 1; k++) {
        if (leftCount[k]! === 0 || rightCount[k]! === 0) continue;
        const cost = leftCount[k]! * leftArea[k]! + rightCount[k]! * rightArea[k]!;
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestSplit = cMin + (k + 1) * binStep;
        }
      }
    }

    let leftN = 0;
    if (bestCost < Infinity && (parentArea <= 0 || bestCost < parentArea * count)) {
      leftN = partition(start, count, bestAxis, bestSplit);
    }

    // Fallback to midpoint split if SAH didn't produce a valid partition.
    if (leftN === 0 || leftN === count) {
      const fallbackAxis: 0 | 1 | 2 = b.cx >= b.cy && b.cx >= b.cz ? 0 : b.cy >= b.cz ? 1 : 2;
      let sum = 0;
      for (let i = start; i < start + count; i++) sum += axisVal(triOrder[i]!, fallbackAxis);
      leftN = partition(start, count, fallbackAxis, sum / count);
    }

    // Degenerate coincident centroids: split strictly by count.
    if (leftN === 0 || leftN === count) {
      leftN = count >> 1;
    }

    const leftIdx = nodeCount;
    const rightIdx = nodeCount + 1;
    nodeCount += 2;
    ensureNodes(nodeCount);

    nodes[base + 3] = leftIdx;
    nodes[base + 7] = 0; // Interior node marker.

    stack.push({ nodeIdx: rightIdx, start: start + leftN, count: count - leftN, depth: depth + 1 });
    stack.push({ nodeIdx: leftIdx, start, count: leftN, depth: depth + 1 });
  }

  return {
    nodes: nodes.slice(0, nodeCount * BVH_NODE_STRIDE),
    triOrder,
    nodeCount,
    triCount,
    maxDepth,
  };
}

function slabHitDist(
  nodes: Float32Array,
  base: number,
  ox: number,
  oy: number,
  oz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  tMin: number,
  tMax: number,
): number {
  const tx1 = (nodes[base]! - ox) * invDx;
  const tx2 = (nodes[base + 4]! - ox) * invDx;
  let t0 = tx1 < tx2 ? tx1 : tx2;
  let t1 = tx1 > tx2 ? tx1 : tx2;

  const ty1 = (nodes[base + 1]! - oy) * invDy;
  const ty2 = (nodes[base + 5]! - oy) * invDy;
  const tyn = ty1 < ty2 ? ty1 : ty2;
  const tyx = ty1 > ty2 ? ty1 : ty2;
  if (tyn > t0) t0 = tyn;
  if (tyx < t1) t1 = tyx;

  const tz1 = (nodes[base + 2]! - oz) * invDz;
  const tz2 = (nodes[base + 6]! - oz) * invDz;
  const tzn = tz1 < tz2 ? tz1 : tz2;
  const tzx = tz1 > tz2 ? tz1 : tz2;
  if (tzn > t0) t0 = tzn;
  if (tzx < t1) t1 = tzx;

  if (t1 >= Math.max(t0, tMin) && t0 <= tMax) {
    return t0 < tMin ? tMin : t0;
  }
  return Infinity;
}

/**
 * Trace a single ray against `bvh` using near-child-first ordered traversal
 * and Möller–Trumbore ray-triangle intersection.
 */
export function traceBvhRay(
  bvh: FlatBvh,
  positions: Float32Array,
  indices: Uint32Array,
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  tMin = 1e-4,
  tMax = 1e30,
  anyHit = false,
): BvhRayHit | null {
  if (bvh.nodeCount === 0) return null;

  const ox = origin[0];
  const oy = origin[1];
  const oz = origin[2];
  const dx = dir[0];
  const dy = dir[1];
  const dz = dir[2];
  const invDx = Math.abs(dx) > 1e-12 ? 1 / dx : dx >= 0 ? 1e12 : -1e12;
  const invDy = Math.abs(dy) > 1e-12 ? 1 / dy : dy >= 0 ? 1e12 : -1e12;
  const invDz = Math.abs(dz) > 1e-12 ? 1 / dz : dz >= 0 ? 1e12 : -1e12;

  const { nodes, triOrder } = bvh;
  if (slabHitDist(nodes, 0, ox, oy, oz, invDx, invDy, invDz, tMin, tMax) === Infinity) {
    return null;
  }

  let closestT = tMax;
  let bestTri = -1;
  let bestU = 0;
  let bestV = 0;

  const stack = new Int32Array(64);
  let sp = 0;
  stack[sp++] = 0;

  while (sp > 0) {
    const nodeIdx = stack[--sp]!;
    const base = nodeIdx * BVH_NODE_STRIDE;
    const triCount = nodes[base + 7]!;
    const first = nodes[base + 3]!;

    if (triCount > 0) {
      for (let k = 0; k < triCount; k++) {
        const triIndex = triOrder[first + k]!;
        const i0 = indices[triIndex * 3]! * 3;
        const i1 = indices[triIndex * 3 + 1]! * 3;
        const i2 = indices[triIndex * 3 + 2]! * 3;

        const v0x = positions[i0]!;
        const v0y = positions[i0 + 1]!;
        const v0z = positions[i0 + 2]!;
        const e1x = positions[i1]! - v0x;
        const e1y = positions[i1 + 1]! - v0y;
        const e1z = positions[i1 + 2]! - v0z;
        const e2x = positions[i2]! - v0x;
        const e2y = positions[i2 + 1]! - v0y;
        const e2z = positions[i2 + 2]! - v0z;

        const hx = dy * e2z - dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (Math.abs(det) < 1e-10) continue;

        const invDet = 1 / det;
        const sx = ox - v0x;
        const sy = oy - v0y;
        const sz = oz - v0z;
        const u = invDet * (sx * hx + sy * hy + sz * hz);
        if (u < 0 || u > 1) continue;

        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = invDet * (dx * qx + dy * qy + dz * qz);
        if (v < 0 || u + v > 1) continue;

        const t = invDet * (e2x * qx + e2y * qy + e2z * qz);
        if (t >= tMin && t < closestT) {
          closestT = t;
          bestTri = triIndex;
          bestU = u;
          bestV = v;
          if (anyHit) return { t, triIndex, u, v };
        }
      }
      continue;
    }

    const leftIdx = first;
    const rightIdx = first + 1;
    const dLeft = slabHitDist(nodes, leftIdx * BVH_NODE_STRIDE, ox, oy, oz, invDx, invDy, invDz, tMin, closestT);
    const dRight = slabHitDist(nodes, rightIdx * BVH_NODE_STRIDE, ox, oy, oz, invDx, invDy, invDz, tMin, closestT);

    if (dLeft !== Infinity && dRight !== Infinity) {
      if (dLeft < dRight) {
        if (sp < 62) {
          stack[sp++] = rightIdx;
          stack[sp++] = leftIdx;
        }
      } else {
        if (sp < 62) {
          stack[sp++] = leftIdx;
          stack[sp++] = rightIdx;
        }
      }
    } else if (dLeft !== Infinity) {
      if (sp < 63) stack[sp++] = leftIdx;
    } else if (dRight !== Infinity) {
      if (sp < 63) stack[sp++] = rightIdx;
    }
  }

  if (bestTri < 0) return null;
  return { t: closestT, triIndex: bestTri, u: bestU, v: bestV };
}
