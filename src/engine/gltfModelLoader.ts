import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { DigitalHumanLodTier } from '../data/digitalHumanManifest';
import { REGION_CODE, type AnatomicalLandmarks3D } from './anatomicalMesh';
import {
  classifyDigitalHumanPart,
  enhanceImportedDigitalHumanMaterials,
} from './digitalHumanMaterials';

/**
 * Formal Production GLB/GLTF Digital Human Asset Specification.
 * External studio-sculpted human character models (Blender MPFB2 / MakeHuman / DAZ /
 * scanned digital humans) conforming to this contract automatically receive:
 *   - KTX2 BasisU, Draco & Meshopt GPU-compressed decoding
 *   - Dual-lobe specular + pre-integrated dermal SSS skin shader upgrade
 *   - Automatic cornea catchlights & alpha-hashed hair-card shader upgrade
 *   - Skeletal animation, 6 standard body shape keys, XPBD soft-body deformation
 *   - Native GLB underwear detection + automatic 3D BIKINI garment surface conforming
 */
export const GLB_ANATOMICAL_ASSET_SPEC = {
  format: 'glTF 2.0 binary (.glb) or .gltf with Draco, Meshopt & KTX2 BasisU support',
  coordinateSystem: 'Right-handed Y-up, +Z facing Front camera, feet grounded at y = 0',
  targetHeightMeters: 1.7,
  recommendedTrianglesDesktop: '20,000–35,000',
  recommendedTrianglesMobile: '10,000–16,000',
  expectedMorphTargets: [
    'Size_Slim',
    'Size_Plus',
    'Bust_Fullness',
    'Hip_Fullness',
    'Glute_Fullness',
    'Waist_Contour',
  ] as const,
  vertexColorSoftBodyChannels: {
    red: 'Breast soft-tissue mobility weight (0..1)',
    green: 'Buttock soft-tissue mobility weight (0..1)',
    blue: 'Hip/thigh secondary mobility weight (0..1)',
  },
  expectedBoneNames: [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftShoulder',
    'RightShoulder',
  ] as const,
} as const;

export interface LoadedGltfAssetReport {
  sourceName: string;
  meshCount: number;
  triangleCount: number;
  hasSkeleton: boolean;
  boneCount: number;
  animationClipNames: string[];
  matchedMorphTargets: string[];
  hasVertexColorWeights: boolean;
  skinMeshes: number;
  hairCardMeshes: number;
  eyeMeshes: number;
  nativeGarmentMeshes: number;
  maxTextureResolution: number;
  lodTier: DigitalHumanLodTier;
  normalizedHeightMeters: number;
  warnings: string[];
}

export interface PreparedGltfCharacter {
  root: THREE.Group;
  primaryBodyMesh: THREE.Mesh | THREE.SkinnedMesh;
  /** World-space (characterRoot-space) vertex positions of primaryBodyMesh at bind/import time */
  primaryBodyRootPositions: Float32Array;
  /** Triangle indices of primaryBodyMesh */
  primaryBodyIndices: Uint32Array;
  /** Native underwear/swimwear meshes detected inside the GLB (toggleable under Signature) */
  nativeGarmentObjects: THREE.Mesh[];
  /** Live key-light direction uniforms bound to all upgraded GLB skin shaders */
  skinKeyLightUniforms: Array<{ value: THREE.Vector3 }>;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  morphMap: Map<string, { mesh: THREE.Mesh; index: number }[]>;
  regionIds: Uint8Array;
  mobilityWeights: Float32Array;
  landmarks: AnatomicalLandmarks3D;
  report: LoadedGltfAssetReport;
}

/**
 * Pure validation helper inspecting geometry, rigging, and digital-human material metadata
 * from any loaded GLTF asset. Decoupled so it can be unit-tested cleanly in Node without WebGL.
 */
export function validateAnatomicalAssetMetadata(meta: {
  sourceName: string;
  meshCount: number;
  triangleCount: number;
  hasSkeleton: boolean;
  boneCount?: number;
  animationClipNames: string[];
  morphTargetNames: string[];
  hasVertexColorWeights: boolean;
  rawHeight: number;
  skinMeshes?: number;
  hairCardMeshes?: number;
  eyeMeshes?: number;
  nativeGarmentMeshes?: number;
  maxTextureResolution?: number;
  lodTier?: DigitalHumanLodTier;
}): LoadedGltfAssetReport {
  const warnings: string[] = [];
  if (meta.meshCount === 0) {
    warnings.push('No renderable mesh primitives found in GLB asset.');
  }
  if (meta.triangleCount > 95_000) {
    warnings.push(
      `High triangle count (${meta.triangleCount.toLocaleString()} tris); recommend <= 35,000 desktop / <= 16,000 mobile.`,
    );
  }
  if (meta.rawHeight <= 0.01) {
    warnings.push('Bounding box height near zero; scale normalization clamped.');
  }

  const lowerSet = new Set(meta.morphTargetNames.map((n) => n.toLowerCase()));
  const matchedMorphTargets = GLB_ANATOMICAL_ASSET_SPEC.expectedMorphTargets.filter((target) =>
    lowerSet.has(target.toLowerCase()),
  );

  if (matchedMorphTargets.length === 0) {
    warnings.push(
      'Standard anatomical morph targets not found; automatic 3D volumetric deformation fallback enabled.',
    );
  }
  if (!meta.hasVertexColorWeights) {
    warnings.push(
      'COLOR_0 soft-body weight attribute absent; automatic anatomical region weighting computed from mesh geometry.',
    );
  }

  return {
    sourceName: meta.sourceName,
    meshCount: meta.meshCount,
    triangleCount: meta.triangleCount,
    hasSkeleton: meta.hasSkeleton,
    boneCount: meta.boneCount ?? 0,
    animationClipNames: [...meta.animationClipNames],
    matchedMorphTargets,
    hasVertexColorWeights: meta.hasVertexColorWeights,
    skinMeshes: meta.skinMeshes ?? 0,
    hairCardMeshes: meta.hairCardMeshes ?? 0,
    eyeMeshes: meta.eyeMeshes ?? 0,
    nativeGarmentMeshes: meta.nativeGarmentMeshes ?? 0,
    maxTextureResolution: meta.maxTextureResolution ?? 0,
    lodTier: meta.lodTier ?? 'desktop',
    normalizedHeightMeters: GLB_ANATOMICAL_ASSET_SPEC.targetHeightMeters,
    warnings,
  };
}

/**
 * Pure automatic soft-body anatomical weight classifier for any normalized standing human mesh
 * (y in [0..1.70], +Z front) when COLOR_0 vertex weights are not authored in the GLB.
 */
export function computeAutoSoftBodyWeights(
  positions: Float32Array,
  heightMeters = 1.7,
): { regionIds: Uint8Array; mobilityWeights: Float32Array } {
  const vCount = positions.length / 3;
  const regionIds = new Uint8Array(vCount);
  const mobilityWeights = new Float32Array(vCount);
  const invH = 1 / Math.max(0.1, heightMeters);

  for (let i = 0; i < vCount; i++) {
    const x = positions[i * 3];
    const yNorm = positions[i * 3 + 1] * invH; // 0 = feet, 1 = head crown
    const z = positions[i * 3 + 2];

    // Chest/bust band: ~64%..78% of height, front +Z
    if (yNorm >= 0.64 && yNorm <= 0.78 && z > 0.04 && Math.abs(x) < 0.2) {
      const dy = (yNorm - 0.712) / 0.045;
      const dx = (Math.abs(x) - 0.088) / 0.068;
      const w = Math.exp(-0.5 * (dx * dx + dy * dy)) * Math.min(1, (z - 0.04) / 0.07);
      if (w > 0.1) {
        regionIds[i] = x < 0 ? REGION_CODE.leftBust : REGION_CODE.rightBust;
        mobilityWeights[i] = Math.min(1, w);
        continue;
      }
    }

    // Gluteal band: ~43%..56% of height, back -Z
    if (yNorm >= 0.43 && yNorm <= 0.56 && z < -0.04 && Math.abs(x) < 0.22) {
      const dy = (yNorm - 0.493) / 0.05;
      const dx = (Math.abs(x) - 0.086) / 0.082;
      const w = Math.exp(-0.5 * (dx * dx + dy * dy)) * Math.min(1, (-z - 0.04) / 0.08);
      if (w > 0.1) {
        regionIds[i] = x < 0 ? REGION_CODE.leftGlute : REGION_CODE.rightGlute;
        mobilityWeights[i] = Math.min(1, w);
        continue;
      }
    }

    // Lateral hip band
    if (yNorm >= 0.44 && yNorm <= 0.58 && Math.abs(x) >= 0.12 && Math.abs(x) < 0.25) {
      const dy = (yNorm - 0.5) / 0.055;
      const w = Math.exp(-0.5 * dy * dy) * 0.5;
      if (w > 0.1) {
        regionIds[i] = REGION_CODE.hip;
        mobilityWeights[i] = Math.min(1, w);
      }
    }
  }

  return { regionIds, mobilityWeights };
}

/**
 * Production GLB/GLTF Digital Human Asset Loader supporting URL or local File/ArrayBuffer imports
 * with Draco, Meshopt, and KTX2 BasisU decoding, automatic digital-human material upgrade
 * (dual-lobe SSS skin, cornea catchlights, alpha-hashed hair cards, native garment detection),
 * and XPBD soft-body weight binding.
 */
export class AnatomicalGltfLoader {
  private gltfLoader: GLTFLoader;
  private dracoLoader: DRACOLoader;
  private ktx2Loader: KTX2Loader | null = null;
  private maxAnisotropy: number;
  private lodTier: DigitalHumanLodTier;

  constructor(
    renderer?: THREE.WebGLRenderer,
    options?: { isMobileTier?: boolean; maxAnisotropy?: number },
  ) {
    this.lodTier = options?.isMobileTier ? 'mobile' : 'desktop';
    this.maxAnisotropy = options?.maxAnisotropy ?? (options?.isMobileTier ? 4 : 8);

    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);

    if (renderer) {
      this.ktx2Loader = new KTX2Loader();
      this.ktx2Loader.setTranscoderPath(
        'https://unpkg.com/three@0.188.0/examples/jsm/libs/basis/',
      );
      this.ktx2Loader.detectSupport(renderer);
      this.gltfLoader.setKTX2Loader(this.ktx2Loader);
    }
  }

  public async loadFromUrl(
    url: string,
    keyLightDir = new THREE.Vector3(0.45, 0.72, 0.52),
    lodTierOverride?: DigitalHumanLodTier,
  ): Promise<PreparedGltfCharacter> {
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      this.gltfLoader.load(url, resolve, undefined, reject);
    });
    const name = url.split('/').pop() || 'custom-model.glb';
    return this.prepareLoadedGltf(gltf, name, keyLightDir, lodTierOverride ?? this.lodTier);
  }

  public async loadFromFile(
    file: File,
    keyLightDir = new THREE.Vector3(0.45, 0.72, 0.52),
  ): Promise<PreparedGltfCharacter> {
    const buffer = await file.arrayBuffer();
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      this.gltfLoader.parse(buffer, '', resolve, reject);
    });
    return this.prepareLoadedGltf(gltf, file.name, keyLightDir, this.lodTier);
  }

  private prepareLoadedGltf(
    gltf: GLTF,
    sourceName: string,
    keyLightDir: THREE.Vector3,
    lodTier: DigitalHumanLodTier,
  ): PreparedGltfCharacter {
    const root = new THREE.Group();
    root.name = `gltf_character_${sourceName}`;
    const scene = gltf.scene;

    // Normalize bounding box to exact target height (1.70 m), centered X/Z, grounded at y = 0
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const rawHeight = Math.max(0.001, size.y);
    const scale = GLB_ANATOMICAL_ASSET_SPEC.targetHeightMeters / rawHeight;
    scene.scale.setScalar(scale);
    scene.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    root.add(scene);
    root.updateMatrixWorld(true);

    // Upgrade skin, cornea/eye, hair-card, lash, teeth, nail & native garment materials automatically
    const matSummary = enhanceImportedDigitalHumanMaterials(
      scene,
      keyLightDir,
      this.maxAnisotropy,
    );

    let meshCount = 0;
    let triangleCount = 0;
    let hasSkeleton = false;
    let boneCount = 0;
    let hasVertexColorWeights = false;
    let primaryBodyMesh: THREE.Mesh | THREE.SkinnedMesh | null = null;
    let bestBodyScore = -1;
    const allMorphNames: string[] = [];
    const morphMap = new Map<string, { mesh: THREE.Mesh; index: number }[]>();

    scene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        boneCount++;
      }
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        hasSkeleton = true;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        meshCount++;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const geo = mesh.geometry;
        const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
        if (posAttr) {
          const triCount = geo.index ? geo.index.count / 3 : posAttr.count / 3;
          triangleCount += Math.round(triCount);

          // Prefer skin/body mesh as primaryBodyMesh over hair cards or native garments
          const firstMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const role = classifyDigitalHumanPart(mesh.name || '', firstMat?.name || '', false);
          const roleBonus =
            role === 'skin'
              ? 4.0
              : role === 'nativeGarment' || role === 'hair' || role === 'eyelash' || role === 'eye' || role === 'cornea'
                ? 0.05
                : 1.0;
          const score = posAttr.count * roleBonus;
          if (score > bestBodyScore) {
            bestBodyScore = score;
            primaryBodyMesh = mesh;
          }
        }
        if (geo.attributes.color) {
          hasVertexColorWeights = true;
        }
        if (mesh.morphTargetDictionary) {
          for (const [name, idx] of Object.entries(mesh.morphTargetDictionary)) {
            allMorphNames.push(name);
            const list = morphMap.get(name.toLowerCase()) ?? [];
            list.push({ mesh, index: idx });
            morphMap.set(name.toLowerCase(), list);
          }
        }
      }
    });

    if (!primaryBodyMesh) {
      throw new Error(`GLB asset "${sourceName}" contains no mesh geometry.`);
    }

    const bodyMesh = primaryBodyMesh as THREE.Mesh | THREE.SkinnedMesh;
    const bodyGeo = bodyMesh.geometry;
    const posAttr = bodyGeo.attributes.position as THREE.BufferAttribute;

    // Transform primary body mesh vertices into normalized characterRoot space (y in [0..1.70])
    const primaryBodyRootPositions = new Float32Array(posAttr.count * 3);
    const tmp = new THREE.Vector3();
    const matWorld = bodyMesh.matrixWorld;
    for (let i = 0; i < posAttr.count; i++) {
      tmp.fromBufferAttribute(posAttr, i).applyMatrix4(matWorld);
      primaryBodyRootPositions[i * 3] = tmp.x;
      primaryBodyRootPositions[i * 3 + 1] = tmp.y;
      primaryBodyRootPositions[i * 3 + 2] = tmp.z;
    }

    let primaryBodyIndices: Uint32Array;
    if (bodyGeo.index) {
      primaryBodyIndices = new Uint32Array(bodyGeo.index.array);
    } else {
      primaryBodyIndices = new Uint32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) primaryBodyIndices[i] = i;
    }

    // Extract soft-body weights from COLOR_0 if present, otherwise auto-classify in normalized space
    let regionIds: Uint8Array;
    let mobilityWeights: Float32Array;
    const colorAttr = bodyGeo.attributes.color as THREE.BufferAttribute | undefined;
    if (colorAttr && colorAttr.count === posAttr.count) {
      regionIds = new Uint8Array(posAttr.count);
      mobilityWeights = new Float32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) {
        const r = colorAttr.getX(i);
        const g = colorAttr.getY(i);
        const b = colorAttr.getZ(i);
        const x = primaryBodyRootPositions[i * 3];
        const m = Math.max(r, g, b);
        if (m > 0.08) {
          if (r === m) {
            regionIds[i] = x < 0 ? REGION_CODE.leftBust : REGION_CODE.rightBust;
            mobilityWeights[i] = Math.min(1, r);
          } else if (g === m) {
            regionIds[i] = x < 0 ? REGION_CODE.leftGlute : REGION_CODE.rightGlute;
            mobilityWeights[i] = Math.min(1, g);
          } else {
            regionIds[i] = REGION_CODE.hip;
            mobilityWeights[i] = Math.min(1, b);
          }
        }
      }
    } else {
      const auto = computeAutoSoftBodyWeights(
        primaryBodyRootPositions,
        GLB_ANATOMICAL_ASSET_SPEC.targetHeightMeters,
      );
      regionIds = auto.regionIds;
      mobilityWeights = auto.mobilityWeights;
    }

    const clips = gltf.animations ?? [];
    const mixer = clips.length > 0 ? new THREE.AnimationMixer(root) : null;

    const report = validateAnatomicalAssetMetadata({
      sourceName,
      meshCount,
      triangleCount,
      hasSkeleton,
      boneCount,
      animationClipNames: clips.map((c) => c.name),
      morphTargetNames: allMorphNames,
      hasVertexColorWeights,
      rawHeight,
      skinMeshes: matSummary.skinMeshes,
      hairCardMeshes: matSummary.hairCardMeshes,
      eyeMeshes: matSummary.eyeMeshes,
      nativeGarmentMeshes: matSummary.nativeGarmentMeshes,
      maxTextureResolution: matSummary.maxTextureResolution,
      lodTier,
    });

    const landmarks: AnatomicalLandmarks3D = {
      leftBust: [-0.09, 1.21, 0.165],
      rightBust: [0.09, 1.21, 0.165],
      waistHip: [0, 0.9, 0.115],
      leftGlute: [-0.085, 0.84, -0.185],
      rightGlute: [0.085, 0.84, -0.185],
      backBand: [0, 1.16, -0.115],
      shoulderY: 1.355,
      bustY: 1.21,
      underbustY: 1.15,
      waistY: 1.03,
      hipY: 0.84,
      crotchY: 0.725,
      thighTopY: 0.77,
    };

    return {
      root,
      primaryBodyMesh: bodyMesh,
      primaryBodyRootPositions,
      primaryBodyIndices,
      nativeGarmentObjects: matSummary.nativeGarmentObjects,
      skinKeyLightUniforms: matSummary.skinKeyLightUniforms,
      mixer,
      clips,
      morphMap,
      regionIds,
      mobilityWeights,
      landmarks,
      report,
    };
  }

  public dispose(): void {
    this.dracoLoader.dispose();
    this.ktx2Loader?.dispose();
  }
}
