import * as THREE from 'three';

/**
 * Self-contained 3D Mesh Exporter for Blender & other DCC tools.
 * Supports:
 * - Binary glTF 2.0 (.glb): Preserves full Parent-Child hierarchy, transforms, and PBR materials/colors.
 * - Wavefront OBJ (.obj): Universal 3D geometry format.
 */

function pad4(n) {
  return (n + 3) & ~3;
}

function appendAligned(chunks, state, typedArray) {
  const byteOffset = pad4(state.byteLength);
  const padBytes = byteOffset - state.byteLength;
  if (padBytes > 0) {
    chunks.push(new Uint8Array(padBytes));
    state.byteLength += padBytes;
  }
  const bytes = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  chunks.push(bytes);
  state.byteLength += bytes.byteLength;
  return { byteOffset, byteLength: bytes.byteLength };
}

function getLinearRGBA(mat) {
  const color = mat?.color ? mat.color.clone() : new THREE.Color('#cccccc');
  const alpha = mat?.transparent ? (mat.opacity ?? 1.0) : 1.0;
  return [color.r, color.g, color.b, alpha];
}

/**
 * Export one or more Three.js Object3D roots as a spec-compliant glTF 2.0 binary (.glb) Blob.
 */
export function buildGLBBlob(roots) {
  const rootList = Array.isArray(roots) ? roots.filter(Boolean) : [roots].filter(Boolean);
  if (!rootList.length) throw new Error('沒有可匯出的 3D 物件');

  const gltf = {
    asset: { version: '2.0', generator: 'Director Studio Unified' },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };

  const binChunks = [];
  const binState = { byteLength: 0 };
  const matCache = new Map();

  function getOrCreateMaterialIndex(mat) {
    const m = Array.isArray(mat) ? mat[0] : mat;
    const rgba = getLinearRGBA(m);
    const rough = typeof m?.roughness === 'number' ? m.roughness : 0.5;
    const metal = typeof m?.metalness === 'number' ? m.metalness : 0.1;
    const doubleSided = m?.side === THREE.DoubleSide;
    const key = `${rgba.map((v) => v.toFixed(3)).join(',')}|${rough.toFixed(2)}|${metal.toFixed(2)}|${doubleSided}`;
    if (matCache.has(key)) return matCache.get(key);

    const matDef = {
      name: m?.name || `Material_${gltf.materials.length}`,
      pbrMetallicRoughness: {
        baseColorFactor: rgba,
        roughnessFactor: Math.max(0, Math.min(1, rough)),
        metallicFactor: Math.max(0, Math.min(1, metal)),
      },
      doubleSided,
    };
    if (rgba[3] < 0.999) {
      matDef.alphaMode = 'BLEND';
    }
    const idx = gltf.materials.length;
    gltf.materials.push(matDef);
    matCache.set(key, idx);
    return idx;
  }

  function addMesh(mesh) {
    let geom = mesh.geometry;
    if (!geom || !geom.attributes?.position) return null;

    // Clone so we never mutate live scene geometry
    geom = geom.clone();
    if (!geom.attributes.normal) {
      geom.computeVertexNormals();
    }

    const posAttr = geom.attributes.position;
    const normAttr = geom.attributes.normal;
    const count = posAttr.count;
    if (count === 0) {
      geom.dispose();
      return null;
    }

    const posArr = new Float32Array(count * 3);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      posArr[i * 3] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }

    const posSlice = appendAligned(binChunks, binState, posArr);
    const posBvIdx = gltf.bufferViews.length;
    gltf.bufferViews.push({
      buffer: 0,
      byteOffset: posSlice.byteOffset,
      byteLength: posSlice.byteLength,
      target: 34962, // ARRAY_BUFFER
    });
    const posAccIdx = gltf.accessors.length;
    gltf.accessors.push({
      bufferView: posBvIdx,
      componentType: 5126, // FLOAT
      count,
      type: 'VEC3',
      min,
      max,
    });

    const attributes = { POSITION: posAccIdx };

    if (normAttr && normAttr.count === count) {
      const normArr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        normArr[i * 3] = normAttr.getX(i);
        normArr[i * 3 + 1] = normAttr.getY(i);
        normArr[i * 3 + 2] = normAttr.getZ(i);
      }
      const normSlice = appendAligned(binChunks, binState, normArr);
      const normBvIdx = gltf.bufferViews.length;
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: normSlice.byteOffset,
        byteLength: normSlice.byteLength,
        target: 34962,
      });
      const normAccIdx = gltf.accessors.length;
      gltf.accessors.push({
        bufferView: normBvIdx,
        componentType: 5126,
        count,
        type: 'VEC3',
      });
      attributes.NORMAL = normAccIdx;
    }

    const primitive = {
      attributes,
      material: getOrCreateMaterialIndex(mesh.material),
      mode: 4, // TRIANGLES
    };

    if (geom.index) {
      const idxAttr = geom.index;
      const idxCount = idxAttr.count;
      const idxArr = new Uint32Array(idxCount);
      for (let i = 0; i < idxCount; i++) {
        idxArr[i] = idxAttr.getX(i);
      }
      const idxSlice = appendAligned(binChunks, binState, idxArr);
      const idxBvIdx = gltf.bufferViews.length;
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: idxSlice.byteOffset,
        byteLength: idxSlice.byteLength,
        target: 34963, // ELEMENT_ARRAY_BUFFER
      });
      const idxAccIdx = gltf.accessors.length;
      gltf.accessors.push({
        bufferView: idxBvIdx,
        componentType: 5125, // UNSIGNED_INT
        count: idxCount,
        type: 'SCALAR',
      });
      primitive.indices = idxAccIdx;
    }

    geom.dispose();

    const meshIdx = gltf.meshes.length;
    gltf.meshes.push({
      name: mesh.name || `Mesh_${meshIdx}`,
      primitives: [primitive],
    });
    return meshIdx;
  }

  function processNode(obj, isRoot = false) {
    if (!obj || obj.userData?.isEmptyVisual) return null;
    if (obj.visible === false) return null;

    if (isRoot) obj.updateMatrixWorld(true);
    const node = {};
    if (obj.name) node.name = obj.name;

    // For top-level exported roots, bake world transform so they land in Blender at their scene position
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    if (isRoot) {
      obj.matrixWorld.decompose(pos, quat, scl);
    } else {
      obj.matrix.decompose(pos, quat, scl);
    }

    if (pos.lengthSq() > 1e-10) node.translation = [pos.x, pos.y, pos.z];
    if (Math.abs(quat.x) > 1e-6 || Math.abs(quat.y) > 1e-6 || Math.abs(quat.z) > 1e-6 || Math.abs(quat.w - 1) > 1e-6) {
      node.rotation = [quat.x, quat.y, quat.z, quat.w];
    }
    if (Math.abs(scl.x - 1) > 1e-6 || Math.abs(scl.y - 1) > 1e-6 || Math.abs(scl.z - 1) > 1e-6) {
      node.scale = [scl.x, scl.y, scl.z];
    }

    if (obj.isMesh) {
      const mIdx = addMesh(obj);
      if (mIdx !== null) node.mesh = mIdx;
    }

    const childIndices = [];
    for (const ch of obj.children || []) {
      const ci = processNode(ch, false);
      if (ci !== null) childIndices.push(ci);
    }
    if (childIndices.length) node.children = childIndices;

    // Prune empty non-mesh leaf nodes unless they are root
    if (node.mesh === undefined && !childIndices.length && !isRoot) return null;

    const nodeIdx = gltf.nodes.length;
    gltf.nodes.push(node);
    return nodeIdx;
  }

  for (const r of rootList) {
    const idx = processNode(r, true);
    if (idx !== null) gltf.scenes[0].nodes.push(idx);
  }

  if (!gltf.meshes.length) {
    throw new Error('所選物件沒有可匯出的 3D 網格幾何體');
  }

  // Pad binary buffer to 4 bytes
  const binPad = pad4(binState.byteLength) - binState.byteLength;
  if (binPad > 0) {
    binChunks.push(new Uint8Array(binPad));
    binState.byteLength += binPad;
  }
  gltf.buffers.push({ byteLength: binState.byteLength });

  // Encode JSON chunk (4-byte aligned with spaces 0x20)
  const jsonStr = JSON.stringify(gltf);
  const jsonRaw = new TextEncoder().encode(jsonStr);
  const jsonLen = pad4(jsonRaw.byteLength);
  const jsonChunk = new Uint8Array(jsonLen);
  jsonChunk.fill(0x20);
  jsonChunk.set(jsonRaw, 0);

  const totalLen = 12 + 8 + jsonLen + 8 + binState.byteLength;
  const out = new ArrayBuffer(totalLen);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);

  // Header
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true); // version 2
  dv.setUint32(8, totalLen, true);

  // JSON chunk
  let offset = 12;
  dv.setUint32(offset, jsonLen, true);
  dv.setUint32(offset + 4, 0x4e4f534a, true); // 'JSON'
  u8.set(jsonChunk, offset + 8);
  offset += 8 + jsonLen;

  // BIN chunk
  dv.setUint32(offset, binState.byteLength, true);
  dv.setUint32(offset + 4, 0x004e4942, true); // 'BIN\0'
  offset += 8;
  for (const ch of binChunks) {
    u8.set(ch, offset);
    offset += ch.byteLength;
  }

  return new Blob([out], { type: 'model/gltf-binary' });
}

/**
 * Export one or more Three.js Object3D roots as Wavefront .obj text Blob.
 */
export function buildOBJBlob(roots) {
  const rootList = Array.isArray(roots) ? roots.filter(Boolean) : [roots].filter(Boolean);
  if (!rootList.length) throw new Error('沒有可匯出的 3D 物件');

  const lines = ['# Exported from Director Studio Unified (Blender Compatible)'];
  let vertexOffset = 1;
  let meshCount = 0;

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();

  for (const root of rootList) {
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if (!obj.isMesh || obj.visible === false || obj.userData?.isEmptyVisual) return;
      const geom = obj.geometry;
      if (!geom || !geom.attributes?.position) return;

      meshCount += 1;
      const name = (obj.name || `Mesh_${meshCount}`).replace(/\s+/g, '_');
      lines.push(`o ${name}`);

      const pos = geom.attributes.position;
      const norm = geom.attributes.normal;
      normalMatrix.getNormalMatrix(obj.matrixWorld);

      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        lines.push(`v ${v.x.toFixed(5)} ${v.y.toFixed(5)} ${v.z.toFixed(5)}`);
      }
      if (norm) {
        for (let i = 0; i < norm.count; i++) {
          n.fromBufferAttribute(norm, i).applyMatrix3(normalMatrix).normalize();
          lines.push(`vn ${n.x.toFixed(5)} ${n.y.toFixed(5)} ${n.z.toFixed(5)}`);
        }
      }

      const idx = geom.index;
      if (idx) {
        for (let i = 0; i < idx.count; i += 3) {
          const a = idx.getX(i) + vertexOffset;
          const b = idx.getX(i + 1) + vertexOffset;
          const c = idx.getX(i + 2) + vertexOffset;
          lines.push(norm ? `f ${a}//${a} ${b}//${b} ${c}//${c}` : `f ${a} ${b} ${c}`);
        }
      } else {
        for (let i = 0; i < pos.count; i += 3) {
          const a = i + vertexOffset;
          const b = i + 1 + vertexOffset;
          const c = i + 2 + vertexOffset;
          lines.push(norm ? `f ${a}//${a} ${b}//${b} ${c}//${c}` : `f ${a} ${b} ${c}`);
        }
      }

      vertexOffset += pos.count;
    });
  }

  if (meshCount === 0) {
    throw new Error('所選物件沒有可匯出的 3D 網格幾何體');
  }

  return new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
}
