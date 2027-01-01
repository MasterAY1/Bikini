/**
 * Volumetric 3D Studio Model Stage Orchestrator
 *
 * Replaces the legacy 2D photo-card renderer with a genuine 3D physically-based
 * studio showcase featuring:
 *   - Volumetric 3D anatomical reference mesh + production GLB/GLTF loader
 *   - Unified 3D XPBD soft-body physics & physical raycast surface touch deformation
 *   - Volumetric 3D underwear & beachwear meshes with coupled cloth simulation & PBR fabrics
 *   - Physically based skin rendering with wrap-diffuse SSS & sculpted persona hair
 *   - True 360° OrbitControls, grounded studio plinth, 3-point + RoomEnvironment lighting
 *   - Adaptive GPU / mobile / software-WebGL rendering (fenceSync pacing on software GL)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  BODY_SIZES,
  computeInteractiveModelFit,
  getFabricColorById,
  getFabricMaterialById,
  getGarmentById,
  getOutfitById,
  getStudioLookById,
  getUnderwearCutById,
  type BodySizeId,
  type CameraAngleId,
  type CampaignConfig,
  type FabricColorId,
  type FabricMaterialId,
  type GarmentStyleId,
  type MotionModeId,
  type OutfitId,
  type StudioLookId,
  type UnderwearCutId,
  type ViewSide,
} from '../data/catalog';
import { resolvePersonaGlbUrl } from '../data/digitalHumanManifest';
import {
  REGION_CODE,
  applyBodyMorph3D,
  buildVolumetricFemaleBody,
  computeMorphedLandmarks,
  recomputeMeshNormals,
  stitchTorsoSeamNormals,
  type AnatomicalLandmarks3D,
  type BodyMorph3D,
  type VolumetricBodyData,
} from '../engine/anatomicalMesh';
import { createGarmentMaterialSet, type GarmentMaterialSet } from '../engine/garmentMaterials';
import {
  CoupledGarmentClothSolver,
  buildOutfit3D,
  evaluateBindingPosition,
  sampleBodySurfaceBinding,
  type BuiltOutfit3D,
} from '../engine/garmentMesh3D';
import {
  buildConformedBodySurfaceData,
  syncConformedSurfaceFromLiveGltf,
  type ConformedGltfBodySurface,
} from '../engine/gltfGarmentConformer';
import {
  AnatomicalGltfLoader,
  type LoadedGltfAssetReport,
  type PreparedGltfCharacter,
} from '../engine/gltfModelLoader';
import type { HotspotScreenPosition, HotspotZoneId, StageHotspotSpec } from '../engine/hotspots';
import {
  createSculptedHeadAssembly,
  type SculptedHeadBundle,
} from '../engine/anatomicalHead';
import {
  buildPersonaHairGroup,
  createRealisticSkinMaterial,
  type SkinMaterialBundle,
} from '../engine/skinMaterial';
import { createStudioHdriEnvironment } from '../engine/studioHdri';
import { XpbdSoftBodySolver } from '../engine/xpbdSoftBody';

export type StageInteractionMode = 'touch' | 'turn';

export interface StudioStageInitialState {
  styleId: GarmentStyleId;
  outfitId: OutfitId;
  viewSide: ViewSide;
  underwearCutId: UnderwearCutId;
  fabricMaterialId: FabricMaterialId;
  fabricColorId: FabricColorId;
  bodySizeId: BodySizeId;
  sizeValue: number;
  bustFine: number;
  hipFine: number;
  studioLookId: StudioLookId;
  motionMode: MotionModeId;
  cameraAngle: CameraAngleId;
  campaign: CampaignConfig;
}

export interface StudioStageCallbacks {
  onStabilityUpdate?: (stability: number, testCount: number) => void;
  onImpulseTriggered?: () => void;
  onViewSideSwiped?: (nextSide: ViewSide) => void;
  onZoomChange?: (zoom: number) => void;
}

// Module-scope reusable scratch objects (zero per-frame GC allocations)
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _v3C = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _invCharacterMat = new THREE.Matrix4();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camDir = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rg = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size * 0.48);
  rg.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  rg.addColorStop(0.52, 'rgba(0, 0, 0, 0.24)');
  rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFloorFadeAlphaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rg = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.49);
  rg.addColorStop(0, 'rgba(255, 255, 255, 1)');
  rg.addColorStop(0.45, 'rgba(180, 180, 180, 0.72)');
  rg.addColorStop(0.8, 'rgba(60, 60, 60, 0.18)');
  rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class StudioModelStage {
  private container: HTMLElement;
  private callbacks: StudioStageCallbacks;
  private isSoftwareGl: boolean;
  private isMobileTier: boolean;

  // Core Three.js scene objects
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envTexture: THREE.Texture;
  private envTextureCache = new Map<StudioLookId, THREE.Texture>();

  // Studio lights
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private floorMesh: THREE.Mesh;
  private plinthGroup: THREE.Group;

  // Character rig & reference volumetric mesh
  private characterRoot: THREE.Group;
  private referenceGroup: THREE.Group;
  private bodyData: VolumetricBodyData;
  private morphedRestPositions: Float32Array;
  private bodyGeometry: THREE.BufferGeometry;
  private bodyMesh: THREE.Mesh;
  private skinBundle: SkinMaterialBundle;
  private headBundle: SculptedHeadBundle;
  private hairGroup: THREE.Group | null = null;

  // Garment 3D meshes & coupled cloth solver
  private garmentGroup: THREE.Group;
  private garmentMaterials: GarmentMaterialSet;
  private activeOutfitData: BuiltOutfit3D | null = null;
  private clothSolver: CoupledGarmentClothSolver | null = null;
  private garmentPartMeshes: THREE.Mesh[] = [];
  private strapMeshes: THREE.Mesh[] = [];
  private hardwareMeshes: THREE.Mesh[] = [];
  private raycastTargets: THREE.Object3D[] = [];

  // Optional custom imported / manifest GLB/GLTF digital human + XPBD + radial garment conformer
  private gltfLoader: AnatomicalGltfLoader;
  private customGltf: PreparedGltfCharacter | null = null;
  private customXpbdSolver: XpbdSoftBodySolver | null = null;
  private customConformedSurface: ConformedGltfBodySurface | null = null;
  private customRootPosScratch: Float32Array | null = null;
  private customGltfLoadedFromManualUpload = false;
  private manifestLoadSeq = 0;

  // Unified 3D XPBD soft-body solver
  private xpbdSolver: XpbdSoftBodySolver;
  private hardwareBindings: Array<{
    mesh: THREE.Mesh;
    binding: ReturnType<typeof sampleBodySurfaceBinding>;
  }> = [];
  private hardwareScratchPos = new Float32Array(3);
  private hardwareScratchNormal: [number, number, number] = [0, 0, 1];
  private mobileSimAccum = 0;
  private lastSimStepMs = 0;
  private prevTorsoYaw = 0;
  private prevTorsoYawVel = 0;

  // State mirrored from React UI
  private styleId: GarmentStyleId;
  private outfitId: OutfitId;
  private viewSide: ViewSide;
  private interactionMode: StageInteractionMode = 'touch';
  private underwearCutId: UnderwearCutId;
  private fabricMaterialId: FabricMaterialId;
  private fabricColorId: FabricColorId;
  private bodySizeId: BodySizeId;
  private sizeValue: number;
  private bustFine: number;
  private hipFine: number;
  private studioLookId: StudioLookId;
  private motionMode: MotionModeId;
  private cameraAngle: CameraAngleId;
  private campaign: CampaignConfig;

  // Live morph interpolation
  private currentMorph: BodyMorph3D = {
    sizeDelta: 0,
    bustDelta: 0,
    hipDelta: 0,
    waistDelta: 0,
    thighDelta: 0,
  };
  private targetMorph: BodyMorph3D = {
    sizeDelta: 0,
    bustDelta: 0,
    hipDelta: 0,
    waistDelta: 0,
    thighDelta: 0,
  };
  private landmarks: AnatomicalLandmarks3D;

  // Camera transition & zoom tracking
  private readonly baseCameraDistance = 3.16;
  private targetOrbitAzimuth: number | null = null;
  private targetCamDistance: number | null = null;
  private targetLookY: number | null = null;
  private lastReportedZoom = 1.0;
  private lastCameraAzimuth = 0;
  private lastYawVelocity = 0;

  // Physical 3D touch drag state
  private activeTouchPointerId: number | null = null;
  private lastPointerClientX = 0;
  private lastPointerClientY = 0;
  private lastPointerTime = 0;
  private lastTouchHitLocal = new THREE.Vector3();
  private lastTouchNormalLocal = new THREE.Vector3(0, 0, 1);
  private lastReleaseVelLocal = new THREE.Vector3();

  // Motion, hotspots & lifecycle
  private hotspotUpdater: ((positions: HotspotScreenPosition[]) => void) | null = null;
  private testCount = 0;
  private lastReportedStability = 86;
  private stabilityEmitTimer = 0;
  private motionClock = 0;
  private prevGaitY = 0;
  private prevGaitX = 0;
  private prevGaitVelY = 0;
  private prevGaitVelX = 0;
  private pendingAccelX = 0;
  private pendingAccelY = 0;
  private pendingAccelZ = 0;

  private frameId = 0;
  private disposed = false;
  private lastFrameTimestamp = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initial: StudioStageInitialState,
    callbacks: StudioStageCallbacks = {},
  ) {
    this.container = container;
    this.callbacks = callbacks;

    this.styleId = initial.styleId;
    this.outfitId = initial.outfitId;
    this.viewSide = initial.viewSide;
    this.underwearCutId = initial.underwearCutId;
    this.fabricMaterialId = initial.fabricMaterialId;
    this.fabricColorId = initial.fabricColorId;
    this.bodySizeId = initial.bodySizeId;
    this.sizeValue = initial.sizeValue;
    this.bustFine = initial.bustFine;
    this.hipFine = initial.hipFine;
    this.studioLookId = initial.studioLookId;
    this.motionMode = initial.motionMode;
    this.cameraAngle = initial.cameraAngle;
    this.campaign = { ...initial.campaign };

    this.isSoftwareGl = detectSoftwareWebGL();
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    // Never downgrade desktop scene quality based on container CPU core count; reserve mobile tier for actual mobile screens/touch devices.
    this.isMobileTier =
      typeof window !== 'undefined' && (window.innerWidth < 768 || isCoarsePointer);

    // 1. Initialize WebGLRenderer with ACES Filmic PBR pipeline & mobile/software-WebGL optimization
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: this.isMobileTier ? 'default' : 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    const maxDpr = this.isMobileTier ? 1.5 : 2.0;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr),
    );
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    const maxAnisotropy = Math.min(
      this.isMobileTier ? 4 : 8,
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    // 2. Scene, Fog & Physically Based Equirectangular Studio HDRI IBL (per look)
    this.scene = new THREE.Scene();
    const initLook = getStudioLookById(this.studioLookId);
    this.scene.background = new THREE.Color(initLook.bgHex);
    this.scene.fog = new THREE.FogExp2(initLook.bgHex, 0.085);

    this.envTexture = this.getOrCreateStudioHdri(this.studioLookId);
    this.scene.environment = this.envTexture;

    // 3. Camera & True 360° OrbitControls (responsive framing on both desktop & portrait mobile)
    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 30);
    const startAngle = this.viewSide === 'back' ? Math.PI : 0;
    const initDist = this.computeResponsiveDistance(this.baseCameraDistance, width, height);
    this.camera.position.set(
      Math.sin(startAngle) * initDist,
      0.96,
      Math.cos(startAngle) * initDist,
    );

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.88, 0);
    this.controls.enablePan = false;
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 1.05;
    this.controls.maxDistance = 4.9;
    this.controls.minPolarAngle = Math.PI * 0.2;
    this.controls.maxPolarAngle = Math.PI * 0.68;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      // Cancel any scripted camera animation immediately when user takes control
      this.targetOrbitAzimuth = null;
      this.targetCamDistance = null;
      this.targetLookY = null;
    });
    this.controls.addEventListener('change', () => {
      this.projectHotspotsToScreen();
    });

    // 4. Balanced 3-Point Warm/Cool Studio Lighting Rig
    this.hemiLight = new THREE.HemisphereLight('#DCE8FF', '#3A2E2A', 0.95);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#FFF1DF', 2.48);
    this.keyLight.position.set(1.55, 2.55, 2.15);
    this.keyLight.castShadow = !this.isSoftwareGl;
    const shadowRes = this.isMobileTier ? 512 : 1024;
    this.keyLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.keyLight.shadow.camera.near = 0.4;
    this.keyLight.shadow.camera.far = 7.5;
    this.keyLight.shadow.camera.left = -1.15;
    this.keyLight.shadow.camera.right = 1.15;
    this.keyLight.shadow.camera.top = 2.05;
    this.keyLight.shadow.camera.bottom = -0.35;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight('#CFE0F8', 0.72);
    this.fillLight.position.set(-1.9, 1.35, 1.45);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight('#F9E1C8', 1.45);
    this.rimLight.position.set(-1.35, 2.05, -2.15);
    this.scene.add(this.rimLight);

    // 5. Grounded Luxury Studio Plinth & Seamlessly Faded Cyclorama Floor
    const floorGeo = new THREE.CircleGeometry(6.5, 48);
    const floorAlphaTex = createFloorFadeAlphaTexture();
    const floorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#191D21'),
      roughness: 0.94,
      metalness: 0.02,
      alphaMap: floorAlphaTex,
      transparent: true,
      depthWrite: false,
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = -0.06;
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);

    this.plinthGroup = this.buildStudioPlinth();
    this.scene.add(this.plinthGroup);

    // 6. Build Volumetric 3D Female Anatomical Reference Mesh + Skin SSS + Hair
    this.characterRoot = new THREE.Group();
    this.characterRoot.name = 'studio_character_root';
    this.scene.add(this.characterRoot);

    this.referenceGroup = new THREE.Group();
    this.referenceGroup.name = 'volumetric_reference_character';
    this.characterRoot.add(this.referenceGroup);

    const meshDetail = this.isMobileTier ? 'mobile' : 'high';
    this.bodyData = buildVolumetricFemaleBody(meshDetail);
    this.morphedRestPositions = new Float32Array(this.bodyData.restPositions);
    this.landmarks = computeMorphedLandmarks(this.currentMorph);

    this.bodyGeometry = new THREE.BufferGeometry();
    this.bodyGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.bodyData.positions, 3),
    );
    this.bodyGeometry.setAttribute('normal', new THREE.BufferAttribute(this.bodyData.normals, 3));
    const uvAttr = new THREE.BufferAttribute(this.bodyData.uvs, 2);
    this.bodyGeometry.setAttribute('uv', uvAttr);
    // Second UV channel required by Three.js MeshPhysicalMaterial.aoMap!
    this.bodyGeometry.setAttribute('uv2', uvAttr);
    this.bodyGeometry.setIndex(new THREE.BufferAttribute(this.bodyData.indices, 1));
    this.bodyGeometry.computeTangents();

    const initStyle = getGarmentById(this.styleId);
    this.skinBundle = createRealisticSkinMaterial(
      initStyle.skinToneHex,
      maxAnisotropy,
      this.isMobileTier,
    );
    this.skinBundle.setKeyLightDirection(this.keyLight.position);
    this.bodyMesh = new THREE.Mesh(this.bodyGeometry, this.skinBundle.material);
    this.bodyMesh.name = 'anatomical_body_mesh';
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.referenceGroup.add(this.bodyMesh);

    // Dedicated high-resolution sculpted 3D female head, eyes, lashes, brows, lips & ears
    this.headBundle = createSculptedHeadAssembly(
      this.skinBundle.material,
      this.styleId,
      initStyle.skinToneHex,
      meshDetail,
    );
    this.referenceGroup.add(this.headBundle.group);

    // Multi-layered 3D strand-ribbon salon hair per persona
    this.rebuildPersonaHair();

    // 7. Unified 3D XPBD Soft-Body Solver
    this.xpbdSolver = new XpbdSoftBodySolver({
      positions: this.bodyData.positions,
      indices: this.bodyData.indices,
      regionIds: this.bodyData.regionIds,
      mobilityWeights: this.bodyData.mobilityWeights,
      colliders: this.bodyData.colliders,
    });

    // 8. Volumetric 3D Garments (attached to characterRoot so BOTH reference & imported GLB models wear all 9 outfits!)
    this.garmentGroup = new THREE.Group();
    this.garmentGroup.name = 'garment_3d_group';
    this.characterRoot.add(this.garmentGroup);

    this.garmentMaterials = createGarmentMaterialSet(maxAnisotropy, this.isMobileTier);
    this.gltfLoader = new AnatomicalGltfLoader(this.renderer, {
      isMobileTier: this.isMobileTier,
      maxAnisotropy,
    });

    // Apply initial interactive fit, outfit, materials, lighting & camera
    this.computeTargetMorphFromState();
    this.currentMorph = { ...this.targetMorph };
    this.applyBodyMorphImmediately();
    this.rebuildOutfitMeshes();
    this.syncFabricAndBrandMaterials();
    this.syncSupportConfig();
    this.applyStudioLook(this.studioLookId);
    this.applyCameraPreset(this.cameraAngle);
    void this.loadManifestPersonaIfAvailable(this.styleId);

    // Pre-warm PBR shaders on GPUs (skip on software WebGL per threejs skill)
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 9. Attach 3D Physical Raycast Touch Pointer Listeners & ResizeObserver
    this.bindPointerEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    // Expose clean read-only simulation diagnostic hook for automated physics verification
    if (typeof window !== 'undefined') {
      (window as unknown as { __ATELIER_STAGE_DIAG__?: () => unknown }).__ATELIER_STAGE_DIAG__ = () =>
        this.getSimulationDiagnostics();
    }

    // Paint initial frame synchronously so first paint is never blank on software or hardware WebGL!
    this.projectHotspotsToScreen();
    this.renderer.render(this.scene, this.camera);

    // Start paced render/simulation loop
    this.lastFrameTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  private getOrCreateStudioHdri(lookId: StudioLookId): THREE.Texture {
    const cached = this.envTextureCache.get(lookId);
    if (cached) return cached;
    const tex = createStudioHdriEnvironment(this.renderer, lookId, this.isMobileTier);
    this.envTextureCache.set(lookId, tex);
    return tex;
  }

  private getActiveGarmentBodyData(): VolumetricBodyData {
    return this.customConformedSurface ?? this.bodyData;
  }

  private isShowingNativeGltfGarments(): boolean {
    return Boolean(
      this.customGltf &&
        this.customGltf.nativeGarmentObjects.length > 0 &&
        this.outfitId === 'signature',
    );
  }

  public getSimulationDiagnostics() {
    const activeSolver = this.customXpbdSolver ?? this.xpbdSolver;
    const solverDiag = activeSolver.getDiagnostics();
    const camOffset = _v3A.copy(this.camera.position).sub(this.controls.target);
    const garmentMode = !this.customGltf
      ? 'reference'
      : this.isShowingNativeGltfGarments()
        ? 'native-glb'
        : 'conformed-glb';
    return {
      isMobileTier: this.isMobileTier,
      lodTier: this.isMobileTier ? 'mobile' : 'desktop',
      hdriLookId: this.studioLookId,
      isSoftwareGl: this.isSoftwareGl,
      pixelRatio: this.renderer.getPixelRatio(),
      bodyVertexCount: this.bodyData.positions.length / 3,
      garmentPartCount: this.garmentPartMeshes.length,
      garmentMode,
      customGltfLoaded: Boolean(this.customGltf),
      customGltfReport: this.customGltf?.report ?? null,
      conformedRayCoverage: this.customConformedSurface
        ? Number(this.customConformedSurface.rayHitCoverage.toFixed(3))
        : null,
      cameraAzimuthDeg: Math.round(THREE.MathUtils.radToDeg(Math.atan2(camOffset.x, camOffset.z))),
      lastSimStepMs: Number(this.lastSimStepMs.toFixed(3)),
      ...solverDiag,
    };
  }

  private computeResponsiveDistance(baseDist: number, width: number, height: number): number {
    const aspect = width / Math.max(1, height);
    // On tall portrait mobile screens, pull camera gently back so head & shoulders stay clear of TopBar/title
    if (aspect < 0.85) {
      return baseDist * clamp(0.98 / Math.max(0.45, aspect), 1.0, 1.38);
    }
    return baseDist;
  }

  private buildStudioPlinth(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'studio_plinth';

    // Matte slate studio riser (top strictly at y = 0.0 so feet stand flush!)
    const baseGeo = new THREE.CylinderGeometry(0.56, 0.62, 0.06, 48);
    const baseMat = new THREE.MeshStandardMaterial({
      color: '#202428',
      roughness: 0.72,
      metalness: 0.08,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.03;
    baseMesh.receiveShadow = true;
    group.add(baseMesh);

    // Brushed champagne-brass accent trim ring around plinth edge (varies roughness by >= 0.45)
    const rimGeo = new THREE.TorusGeometry(0.565, 0.0055, 10, 64);
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#C7AE8B',
      roughness: 0.24,
      metalness: 0.88,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.y = -0.003;
    group.add(rimMesh);

    // Soft radial contact shadow disc directly under the standing figure (prevents floating look)
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.CircleGeometry(0.42, 32);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.0025;
    group.add(shadowDisc);

    return group;
  }

  private rebuildPersonaHair(): void {
    if (this.hairGroup) {
      this.referenceGroup.remove(this.hairGroup);
      this.disposeGroupResources(this.hairGroup);
      this.hairGroup = null;
    }
    const maxAniso = Math.min(this.isMobileTier ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy());
    this.hairGroup = buildPersonaHairGroup(this.styleId, maxAniso, this.isMobileTier);
    this.referenceGroup.add(this.hairGroup);
  }

  private disposeGroupResources(group: THREE.Object3D): void {
    const disposedTextures = new Set<THREE.Texture>();
    const disposedMaterials = new Set<THREE.Material>();
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (
            m &&
            !disposedMaterials.has(m) &&
            m !== this.garmentMaterials.fabricMaterial &&
            m !== this.garmentMaterials.brandBandMaterial &&
            m !== this.garmentMaterials.hardwareMaterial &&
            m !== this.skinBundle.material
          ) {
            disposedMaterials.add(m);
            const std = m as THREE.MeshStandardMaterial;
            for (const tex of [std.map, std.normalMap, std.roughnessMap, std.bumpMap, std.alphaMap]) {
              if (tex && !disposedTextures.has(tex)) {
                disposedTextures.add(tex);
                tex.dispose();
              }
            }
            m.dispose();
          }
        }
      }
    });
  }

  private rebuildOutfitMeshes(): void {
    // Clean up old garment geometry buffers
    while (this.garmentGroup.children.length > 0) {
      const child = this.garmentGroup.children[0];
      this.garmentGroup.remove(child);
      this.disposeGroupResources(child);
    }
    this.garmentPartMeshes = [];
    this.strapMeshes = [];
    this.hardwareMeshes = [];
    this.hardwareBindings = [];

    // Toggle native GLB underwear meshes: show ONLY under 'Signature' when the GLB contains them
    const showNativeGltf = this.isShowingNativeGltfGarments();
    if (this.customGltf && this.customGltf.nativeGarmentObjects.length > 0) {
      for (const nativeMesh of this.customGltf.nativeGarmentObjects) {
        nativeMesh.visible = showNativeGltf;
      }
    }

    if (showNativeGltf && this.customGltf) {
      this.garmentGroup.visible = false;
      this.activeOutfitData = null;
      this.clothSolver = null;
      this.raycastTargets = [
        this.customGltf.primaryBodyMesh,
        ...this.customGltf.nativeGarmentObjects,
      ];
      return;
    }

    this.garmentGroup.visible = true;
    const activeBody = this.getActiveGarmentBodyData();
    const detail = this.isMobileTier ? 'mobile' : 'high';
    const outfitData = buildOutfit3D(
      activeBody,
      this.outfitId,
      this.styleId,
      this.underwearCutId,
      detail,
    );
    this.activeOutfitData = outfitData;
    this.clothSolver = new CoupledGarmentClothSolver(outfitData);
    this.clothSolver.snapToBody(activeBody.positions, activeBody.normals);

    // 1. Main sculpted 3D cloth shells & 360° woven brand bands
    for (const part of outfitData.parts) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2));
      geo.setIndex(new THREE.BufferAttribute(part.indices, 1));

      const mat =
        part.kind === 'brandBand'
          ? this.garmentMaterials.brandBandMaterial
          : this.garmentMaterials.fabricMaterial;

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = part.name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (part.kind === 'brandBand') {
        mesh.renderOrder = 2;
      } else {
        mesh.renderOrder = 1;
      }
      this.garmentGroup.add(mesh);
      this.garmentPartMeshes.push(mesh);
    }

    // 2. 3D Tubular Straps (shoulder / halter / racerback) & Metallic Hardware Clasps
    this.rebuildStrapsAndHardware();

    // Update dedicated fast raycast target list (active body + garment shells)
    const primaryBody = this.customGltf ? this.customGltf.primaryBodyMesh : this.bodyMesh;
    this.raycastTargets = [primaryBody, ...this.garmentPartMeshes];
  }

  private rebuildStrapsAndHardware(): void {
    for (const m of this.strapMeshes) {
      this.garmentGroup.remove(m);
      m.geometry.dispose();
    }
    for (const m of this.hardwareMeshes) {
      this.garmentGroup.remove(m);
      m.geometry.dispose();
    }
    this.strapMeshes = [];
    this.hardwareMeshes = [];
    this.hardwareBindings = [];

    if (!this.activeOutfitData) return;

    const activeBody = this.getActiveGarmentBodyData();
    const scratch = this.hardwareScratchPos;

    for (const strap of this.activeOutfitData.straps) {
      const pts: THREE.Vector3[] = [];
      for (const a of strap.anchors) {
        const binding = sampleBodySurfaceBinding(activeBody, a.y, a.theta, a.clearance, 0);
        evaluateBindingPosition(binding, activeBody.positions, activeBody.normals, scratch, 0);
        pts.push(new THREE.Vector3(scratch[0], scratch[1] + (a.liftY ?? 0), scratch[2]));
      }
      if (pts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, 22, strap.radius, 8, false);
        const mesh = new THREE.Mesh(geo, this.garmentMaterials.fabricMaterial);
        mesh.name = strap.name;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.garmentGroup.add(mesh);
        this.strapMeshes.push(mesh);
      }
    }

    const normalOut = this.hardwareScratchNormal;
    for (const hw of this.activeOutfitData.hardwarePoints) {
      const binding = sampleBodySurfaceBinding(activeBody, hw.y, hw.theta, hw.clearance, 0);
      evaluateBindingPosition(
        binding,
        activeBody.positions,
        activeBody.normals,
        scratch,
        0,
        normalOut,
      );
      const geo =
        hw.name === 'front_gore_charm'
          ? new THREE.OctahedronGeometry(hw.size[0] * 0.65, 1)
          : hw.name.startsWith('strap_ring')
            ? new THREE.TorusGeometry(hw.size[0] * 0.48, 0.0014, 8, 18)
            : new THREE.BoxGeometry(hw.size[0], hw.size[1], hw.size[2]);
      const mesh = new THREE.Mesh(geo, this.garmentMaterials.hardwareMaterial);
      mesh.name = hw.name;
      mesh.position.set(scratch[0], scratch[1], scratch[2]);
      mesh.lookAt(
        scratch[0] + normalOut[0],
        scratch[1] + normalOut[1],
        scratch[2] + normalOut[2],
      );
      mesh.castShadow = true;
      this.garmentGroup.add(mesh);
      this.hardwareMeshes.push(mesh);
      this.hardwareBindings.push({ mesh, binding });
    }
  }

  /** Zero-allocation live clasp & gore-charm attachment update during soft-body deformation. */
  private syncHardwareToLiveBody(): void {
    const activeBody = this.getActiveGarmentBodyData();
    const scratch = this.hardwareScratchPos;
    const normalOut = this.hardwareScratchNormal;
    for (let i = 0; i < this.hardwareBindings.length; i++) {
      const { mesh, binding } = this.hardwareBindings[i];
      evaluateBindingPosition(
        binding,
        activeBody.positions,
        activeBody.normals,
        scratch,
        0,
        normalOut,
      );
      mesh.position.set(scratch[0], scratch[1], scratch[2]);
      mesh.lookAt(
        scratch[0] + normalOut[0],
        scratch[1] + normalOut[1],
        scratch[2] + normalOut[2],
      );
    }
  }

  private resolveActiveColorAndInk(): { colorHex: string; bandInkHex: string } {
    const style = getGarmentById(this.styleId);
    const outfit = getOutfitById(this.outfitId);
    const swatch = getFabricColorById(this.fabricColorId);

    if (this.fabricColorId !== 'original') {
      return { colorHex: swatch.hex, bandInkHex: swatch.bandInkHex };
    }

    if (this.outfitId !== 'signature') {
      return { colorHex: outfit.defaultColorHex, bandInkHex: outfit.bandInkHex };
    }

    // Authentic signature color palette per model persona
    const signatureColors: Record<GarmentStyleId, string> = {
      sculpt: '#2B2220', // Espresso Noir Lace
      satin: '#D8C3A8', // Champagne Ivory Satin
      seamless: '#9A7876', // Rose Taupe Modal
      sport: '#22252A', // Onyx Black Knit
      bikini_beach: '#B64C3A', // Terracotta Swim
      onepiece_beach: '#18596B', // Ocean Teal Swim
    };
    return {
      colorHex: signatureColors[this.styleId] ?? '#2B2220',
      bandInkHex: style.bandInkHex,
    };
  }

  private syncFabricAndBrandMaterials(): void {
    const { colorHex, bandInkHex } = this.resolveActiveColorAndInk();
    this.garmentMaterials.updateAppearance({
      materialId: this.fabricMaterialId,
      colorHex,
      brandText: this.campaign.brandName,
      brandStyle: this.campaign.bandStyle,
      showBrand: this.campaign.showWaistbandLogo,
      bandInkHex,
    });
    if (this.customGltf && this.customGltf.nativeGarmentObjects.length > 0) {
      this.garmentMaterials.applyToNativeGltfGarments(this.customGltf.nativeGarmentObjects, {
        materialId: this.fabricMaterialId,
        colorHex,
        useOriginalColor: this.fabricColorId === 'original',
      });
    }
  }

  private computeTargetMorphFromState(): void {
    const style = getGarmentById(this.styleId);
    const fit = computeInteractiveModelFit(style, this.sizeValue, this.bustFine, this.hipFine);

    // Map continuous sizeValue [0..4] (0=S Slim, 2=L Curvy baseline, 4=2XL Plus) to clean 3D volumetric morph weights
    const normSize = (this.sizeValue - 2.0) / 2.0; // -1.0 (S) .. 0.0 (L) .. +1.0 (2XL)
    this.targetMorph = {
      sizeDelta: clamp(normSize, -1.0, 1.05),
      bustDelta: clamp(normSize * 0.65 + this.bustFine * 0.85, -1.05, 1.25),
      hipDelta: clamp(normSize * 0.72 + this.hipFine * 0.88, -1.05, 1.25),
      waistDelta: clamp(fit.morph.waistShift * 3.2, -0.95, 1.1),
      thighDelta: clamp(normSize * 0.65 + this.hipFine * 0.45, -0.95, 1.1),
    };
  }

  private applyBodyMorphImmediately(): void {
    applyBodyMorph3D(this.bodyData, this.currentMorph, this.morphedRestPositions);
    this.bodyData.positions.set(this.morphedRestPositions);
    recomputeMeshNormals(this.bodyData.positions, this.bodyData.indices, this.bodyData.normals);
    stitchTorsoSeamNormals(this.bodyData.normals, this.bodyData.torsoRings, this.bodyData.torsoCols);
    this.xpbdSolver.syncMorphedRestPositions(this.morphedRestPositions, true);
    this.landmarks = computeMorphedLandmarks(this.currentMorph);

    (this.bodyGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.bodyGeometry.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
    this.bodyGeometry.computeBoundingSphere();

    // Also apply to custom GLB morph targets if a custom GLB is mounted
    this.applyMorphsToCustomGltf();
  }

  private applyMorphsToCustomGltf(): void {
    if (!this.customGltf) return;
    const setTarget = (name: string, val: number) => {
      const entries = this.customGltf!.morphMap.get(name.toLowerCase());
      if (!entries) return;
      for (const { mesh, index } of entries) {
        if (mesh.morphTargetInfluences) {
          mesh.morphTargetInfluences[index] = clamp(val, 0, 1);
        }
      }
    };
    setTarget('Size_Slim', Math.max(0, -this.currentMorph.sizeDelta));
    setTarget('Size_Plus', Math.max(0, this.currentMorph.sizeDelta));
    setTarget('Bust_Fullness', clamp(this.currentMorph.bustDelta * 0.5 + 0.5, 0, 1));
    setTarget('Hip_Fullness', clamp(this.currentMorph.hipDelta * 0.5 + 0.5, 0, 1));
    setTarget('Glute_Fullness', clamp(this.currentMorph.hipDelta * 0.5 + 0.5, 0, 1));
    setTarget('Waist_Contour', clamp(this.currentMorph.waistDelta * 0.5 + 0.5, 0, 1));
  }

  private syncSupportConfig(): void {
    const style = getGarmentById(this.styleId);
    const outfit = getOutfitById(this.outfitId);
    const cut = getUnderwearCutById(this.underwearCutId);
    const mat = getFabricMaterialById(this.fabricMaterialId);
    const fit = computeInteractiveModelFit(style, this.sizeValue, this.bustFine, this.hipFine);

    const outfitStiff = this.outfitId === 'signature' ? cut.stiffnessMult : outfit.stiffnessMult;
    const outfitDamp = this.outfitId === 'signature' ? cut.dampingMult : outfit.dampingMult;
    const baseScore = this.outfitId === 'signature' ? style.supportScore : outfit.supportScore;

    const cfg = {
      stiffness: style.stiffness,
      damping: style.damping,
      maxDisplacement: style.maxDisplacement,
      stiffnessMult: outfitStiff * mat.stiffnessMult,
      dampingMult: outfitDamp * mat.dampingMult,
      massScale: fit.massScale,
      motionScale: fit.motionScale,
      baseSupportScore: baseScore,
    };
    this.xpbdSolver.setSupportConfig(cfg);
    this.customXpbdSolver?.setSupportConfig(cfg);
  }

  // ===========================================================================
  // PUBLIC API (100% compatible with App.tsx + Custom GLB Asset Import)
  // ===========================================================================

  public setHotspotPositionUpdater(
    updater: ((positions: HotspotScreenPosition[]) => void) | null,
  ): void {
    this.hotspotUpdater = updater;
    this.projectHotspotsToScreen();
  }

  public setStyle(styleId: GarmentStyleId): void {
    if (this.styleId === styleId) return;
    this.styleId = styleId;
    const style = getGarmentById(styleId);
    this.skinBundle.setSkinTone(style.skinToneHex);
    this.headBundle.updatePersona(styleId, style.skinToneHex);
    this.rebuildPersonaHair();
    this.computeTargetMorphFromState();
    if (this.outfitId === 'signature') {
      this.rebuildOutfitMeshes();
    }
    this.syncFabricAndBrandMaterials();
    this.syncSupportConfig();
    this.xpbdSolver.wake();
    if (!this.customGltfLoadedFromManualUpload) {
      void this.loadManifestPersonaIfAvailable(styleId);
    }
  }

  public setOutfit(outfitId: OutfitId): void {
    if (this.outfitId === outfitId) return;
    this.outfitId = outfitId;
    this.rebuildOutfitMeshes();
    this.syncFabricAndBrandMaterials();
    this.syncSupportConfig();
    this.xpbdSolver.wake();
  }

  public setViewSide(viewSide: ViewSide, animate = true): void {
    this.viewSide = viewSide;
    const desiredAzimuth = viewSide === 'back' ? Math.PI : 0;
    if (animate && !this.isSoftwareGl) {
      this.targetOrbitAzimuth = desiredAzimuth;
    } else {
      const d = this.camera.position.distanceTo(this.controls.target);
      const y = this.camera.position.y;
      const horiz = Math.sqrt(Math.max(0.1, d * d - Math.pow(y - this.controls.target.y, 2)));
      this.camera.position.set(
        Math.sin(desiredAzimuth) * horiz,
        y,
        Math.cos(desiredAzimuth) * horiz,
      );
      this.controls.update();
      this.targetOrbitAzimuth = null;
    }
  }

  public setInteractionMode(mode: StageInteractionMode): void {
    this.interactionMode = mode;
    if (mode === 'turn' && this.activeTouchPointerId !== null) {
      this.endActiveTouch();
    }
  }

  public setUnderwearCut(cutId: UnderwearCutId): void {
    if (this.underwearCutId === cutId) return;
    this.underwearCutId = cutId;
    if (this.outfitId === 'signature') {
      this.rebuildOutfitMeshes();
    }
    this.syncSupportConfig();
  }

  public setFabricMaterial(materialId: FabricMaterialId): void {
    if (this.fabricMaterialId === materialId) return;
    this.fabricMaterialId = materialId;
    this.syncFabricAndBrandMaterials();
    this.syncSupportConfig();
  }

  public setFabricColor(colorId: FabricColorId): void {
    if (this.fabricColorId === colorId) return;
    this.fabricColorId = colorId;
    this.syncFabricAndBrandMaterials();
  }

  public setInteractiveFit(
    sizeValue: number,
    bustFine: number,
    hipFine: number,
    bodySizeId: BodySizeId,
    triggerSubtleImpulse = false,
  ): void {
    this.sizeValue = clamp(sizeValue, 0, BODY_SIZES.length - 1);
    this.bustFine = clamp(bustFine, -1, 1);
    this.hipFine = clamp(hipFine, -1, 1);
    this.bodySizeId = bodySizeId;
    this.computeTargetMorphFromState();
    this.syncSupportConfig();

    if (this.isSoftwareGl) {
      this.currentMorph = { ...this.targetMorph };
      this.applyBodyMorphImmediately();
      this.clothSolver?.snapToBody(this.bodyData.positions, this.bodyData.normals);
      this.rebuildStrapsAndHardware();
      this.markGarmentBuffersDirty();
    }

    if (triggerSubtleImpulse) {
      this.xpbdSolver.applyRegionImpulse('all', 0, -0.09, 0.04);
    }
  }

  public setCampaign(campaign: CampaignConfig): void {
    this.campaign = { ...campaign };
    this.syncFabricAndBrandMaterials();
  }

  public applyStudioLook(lookId: StudioLookId): void {
    this.studioLookId = lookId;
    const look = getStudioLookById(lookId);
    this.scene.background = new THREE.Color(look.bgHex);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(look.bgHex);
    }

    // Swap physically calibrated Studio HDRI IBL dome for this lighting look
    this.envTexture = this.getOrCreateStudioHdri(lookId);
    this.scene.environment = this.envTexture;

    const floorMat = this.floorMesh.material as THREE.MeshStandardMaterial;
    floorMat.color.set(look.bgHex).multiplyScalar(1.06);

    if (lookId === 'golden') {
      this.keyLight.color.set('#FFD4A3');
      this.keyLight.intensity = 2.75;
      this.rimLight.color.set('#FFC178');
      this.rimLight.intensity = 1.65;
      this.hemiLight.color.set('#FCE5CE');
      this.renderer.toneMappingExposure = 1.12;
    } else if (lookId === 'velvet') {
      this.keyLight.color.set('#FFE6D4');
      this.keyLight.intensity = 2.55;
      this.rimLight.color.set('#F5D0BA');
      this.rimLight.intensity = 1.48;
      this.hemiLight.color.set('#E8D6DC');
      this.renderer.toneMappingExposure = 1.09;
    } else if (lookId === 'runway') {
      this.keyLight.color.set('#F4F8FF');
      this.keyLight.intensity = 2.85;
      this.rimLight.color.set('#DCEBFF');
      this.rimLight.intensity = 1.7;
      this.hemiLight.color.set('#D4E2FA');
      this.renderer.toneMappingExposure = 1.15;
    } else {
      // Editorial Noir (default balanced studio beauty light)
      this.keyLight.color.set('#FFF1DF');
      this.keyLight.intensity = 2.6;
      this.rimLight.color.set('#F9E1C8');
      this.rimLight.intensity = 1.48;
      this.hemiLight.color.set('#DCE8FF');
      this.renderer.toneMappingExposure = 1.08;
    }

    this.skinBundle.setKeyLightDirection(this.keyLight.position);
    if (this.customGltf) {
      for (const u of this.customGltf.skinKeyLightUniforms) {
        u.value.copy(this.keyLight.position).normalize();
      }
    }
  }

  public setMotionMode(mode: MotionModeId): void {
    this.motionMode = mode;
    if (mode !== 'still') {
      (this.customXpbdSolver ?? this.xpbdSolver).wake();
    }
  }

  public applyCameraPreset(angle: CameraAngleId): void {
    this.cameraAngle = angle;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const presetTargets: Record<CameraAngleId, { dist: number; lookY: number }> = {
      front: { dist: this.computeResponsiveDistance(this.baseCameraDistance, width, height), lookY: 0.88 },
      upper: { dist: this.computeResponsiveDistance(1.62, width, height), lookY: 1.22 },
      curves: { dist: this.computeResponsiveDistance(1.68, width, height), lookY: 0.86 },
      portrait: { dist: this.computeResponsiveDistance(2.15, width, height), lookY: 1.12 },
    };
    const cfg = presetTargets[angle] ?? presetTargets.front;
    if (this.isSoftwareGl) {
      this.controls.target.y = cfg.lookY;
      _v3A.copy(this.camera.position).sub(this.controls.target).normalize().multiplyScalar(cfg.dist);
      this.camera.position.copy(this.controls.target).add(_v3A);
      this.controls.update();
      this.emitZoomIfChanged();
    } else {
      this.targetCamDistance = cfg.dist;
      this.targetLookY = cfg.lookY;
    }
  }

  public triggerBounceTest(strength = 1): void {
    const s = clamp(strength, 0.3, 1.5);
    const solver = this.customXpbdSolver ?? this.xpbdSolver;
    solver.applyRegionImpulse('all', 0.05 * s, -0.32 * s, 0.14 * s);
    this.testCount++;
    this.callbacks.onImpulseTriggered?.();
    this.callbacks.onStabilityUpdate?.(solver.getLiveStabilityScore(), this.testCount);
  }

  public triggerPhoneShake(): void {
    const solver = this.customXpbdSolver ?? this.xpbdSolver;
    solver.applyRegionImpulse('all', 0.24, -0.30, 0.18);
    this.pendingAccelX += 3.2;
    this.pendingAccelY -= 3.8;
    this.testCount++;
    this.callbacks.onImpulseTriggered?.();
    this.callbacks.onStabilityUpdate?.(solver.getLiveStabilityScore(), this.testCount);
  }

  public applyShakeAcceleration(ax: number, ay: number): void {
    this.pendingAccelX = clamp(this.pendingAccelX + ax * 0.45, -5, 5);
    this.pendingAccelY = clamp(this.pendingAccelY + ay * 0.45, -5, 5);
    const solver = this.customXpbdSolver ?? this.xpbdSolver;
    solver.applyRegionImpulse(
      'all',
      clamp(ax * 0.032, -0.28, 0.28),
      clamp(ay * 0.032, -0.28, 0.28),
      0.06,
    );
    this.testCount++;
    this.callbacks.onImpulseTriggered?.();
    this.callbacks.onStabilityUpdate?.(solver.getLiveStabilityScore(), this.testCount);
  }

  public triggerHotspotTouch(spec: StageHotspotSpec): void {
    const regionMap: Record<HotspotZoneId, number[]> = {
      'left-bust': [REGION_CODE.leftBust],
      'right-bust': [REGION_CODE.rightBust],
      'waist-hip': [REGION_CODE.hip],
      'left-glute': [REGION_CODE.leftGlute],
      'right-glute': [REGION_CODE.rightGlute],
      'back-band': [REGION_CODE.leftGlute, REGION_CODE.rightGlute, REGION_CODE.hip],
    };
    const regions = regionMap[spec.id] ?? [REGION_CODE.leftBust, REGION_CODE.rightBust];
    const zPush = spec.viewSide === 'back' ? 0.22 : -0.22; // Inward compression + natural damped recoil
    const solver = this.customXpbdSolver ?? this.xpbdSolver;
    solver.applyRegionImpulse(
      regions,
      spec.tapImpulse[0] * 1.18,
      spec.tapImpulse[1] * 1.18,
      zPush,
    );
    this.testCount++;
    this.callbacks.onImpulseTriggered?.();
    this.callbacks.onStabilityUpdate?.(solver.getLiveStabilityScore(), this.testCount);
  }

  public startHotspotDrag(
    clientX: number,
    clientY: number,
    pointerId: number,
    spec: StageHotspotSpec,
  ): void {
    const landmarkPos = this.getLandmarkForHotspot(spec.id);
    const hitNormal: [number, number, number] =
      spec.viewSide === 'back' ? [0, 0, -1] : [0, 0, 1];
    const regionCode =
      spec.id === 'left-bust'
        ? REGION_CODE.leftBust
        : spec.id === 'right-bust'
          ? REGION_CODE.rightBust
          : spec.id === 'left-glute'
            ? REGION_CODE.leftGlute
            : spec.id === 'right-glute'
              ? REGION_CODE.rightGlute
              : REGION_CODE.hip;

    this.activeTouchPointerId = pointerId;
    this.lastPointerClientX = clientX;
    this.lastPointerClientY = clientY;
    this.lastPointerTime = performance.now();
    this.lastTouchHitLocal.set(landmarkPos[0], landmarkPos[1], landmarkPos[2]);
    this.lastTouchNormalLocal.set(hitNormal[0], hitNormal[1], hitNormal[2]);
    this.lastReleaseVelLocal.set(0, 0, 0);
    this.controls.enabled = false;
    (this.customXpbdSolver ?? this.xpbdSolver).beginTouch3D(
      landmarkPos,
      hitNormal,
      regionCode,
      0.095,
    );
    this.callbacks.onImpulseTriggered?.();
  }

  public zoomBy(factor: number): void {
    const curDist = this.camera.position.distanceTo(this.controls.target);
    const nextDist = clamp(curDist * factor, this.controls.minDistance, this.controls.maxDistance);
    if (this.isSoftwareGl) {
      _v3A.copy(this.camera.position).sub(this.controls.target).normalize().multiplyScalar(nextDist);
      this.camera.position.copy(this.controls.target).add(_v3A);
      this.controls.update();
      this.emitZoomIfChanged();
    } else {
      this.targetCamDistance = nextDist;
    }
  }

  public resetZoom(): void {
    this.applyCameraPreset('front');
  }

  /**
   * Automatically loads a persona's Desktop/Mobile LOD digital-human GLB if enabled
   * in `src/data/digitalHumanManifest.ts` (zero network requests when disabled).
   */
  private async loadManifestPersonaIfAvailable(styleId: GarmentStyleId): Promise<void> {
    const resolved = resolvePersonaGlbUrl(styleId, this.isMobileTier);
    const seq = ++this.manifestLoadSeq;
    if (!resolved) {
      if (this.customGltf && !this.customGltfLoadedFromManualUpload) {
        this.resetToReferenceModel();
      }
      return;
    }
    try {
      const prepared = await this.gltfLoader.loadFromUrl(
        resolved.url,
        this.keyLight.position,
        resolved.lodTier,
      );
      if (this.disposed || seq !== this.manifestLoadSeq || this.customGltfLoadedFromManualUpload) {
        this.disposeGroupResources(prepared.root);
        return;
      }
      this.mountPreparedGltf(prepared, false);
    } catch {
      // Graceful fallback to reference 3D model if manifest GLB file is missing
    }
  }

  /**
   * Loads an external studio-sculpted GLB/GLTF digital human character file at runtime,
   * automatically upgrading skin/eye/hair-card PBR shaders, binding live XPBD soft-body
   * deformation, and conforming all 9 BIKINI 3D outfits directly onto the imported body mesh.
   */
  public async loadCustomGltfFile(file: File): Promise<LoadedGltfAssetReport> {
    const prepared = await this.gltfLoader.loadFromFile(file, this.keyLight.position);
    this.mountPreparedGltf(prepared, true);
    return prepared.report;
  }

  private mountPreparedGltf(prepared: PreparedGltfCharacter, fromManualUpload: boolean): void {
    if (this.customGltf) {
      this.characterRoot.remove(this.customGltf.root);
      this.disposeGroupResources(this.customGltf.root);
      this.customGltf = null;
      this.customXpbdSolver = null;
      this.customConformedSurface = null;
      this.customRootPosScratch = null;
    }

    this.customGltf = prepared;
    this.customGltfLoadedFromManualUpload = fromManualUpload;
    this.referenceGroup.visible = false;
    this.characterRoot.add(prepared.root);
    this.landmarks = prepared.landmarks;

    // 1. Build radial 3D surface grid conformed onto the imported GLB torso/bust/hips
    this.customConformedSurface = buildConformedBodySurfaceData(
      prepared.primaryBodyRootPositions,
      prepared.primaryBodyIndices,
      this.isMobileTier ? 'mobile' : 'high',
    );
    this.customRootPosScratch = new Float32Array(prepared.primaryBodyRootPositions.length);

    // 2. Bind live XPBD soft-body solver directly onto the imported GLB primary mesh buffers
    const geo = prepared.primaryBodyMesh.geometry;
    const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
    if (posAttr && posAttr.array instanceof Float32Array) {
      this.customXpbdSolver = new XpbdSoftBodySolver({
        positions: posAttr.array,
        indices: prepared.primaryBodyIndices,
        regionIds: prepared.regionIds,
        mobilityWeights: prepared.mobilityWeights,
        colliders: this.bodyData.colliders,
      });
      this.syncSupportConfig();
    }

    if (prepared.mixer && prepared.clips.length > 0) {
      const action = prepared.mixer.clipAction(prepared.clips[0]);
      action.play();
    }

    this.applyMorphsToCustomGltf();
    this.rebuildOutfitMeshes();
    this.syncFabricAndBrandMaterials();
  }

  /**
   * Switches cleanly back from a custom imported GLB model to the built-in volumetric 3D studio figure.
   */
  public resetToReferenceModel(): void {
    this.customGltfLoadedFromManualUpload = false;
    if (this.customGltf) {
      this.characterRoot.remove(this.customGltf.root);
      this.disposeGroupResources(this.customGltf.root);
      this.customGltf = null;
      this.customXpbdSolver = null;
      this.customConformedSurface = null;
      this.customRootPosScratch = null;
    }
    this.referenceGroup.visible = true;
    this.landmarks = computeMorphedLandmarks(this.currentMorph);
    this.rebuildOutfitMeshes();
    this.syncFabricAndBrandMaterials();
  }

  /**
   * Renders a crisp high-resolution campaign poster PNG directly from the live 3D WebGL stage.
   */
  public exportCampaignPoster(meta: {
    brandName: string;
    productName: string;
    sizeNote: string;
    price: string;
    tagline: string;
  }): string {
    // Synchronously render right before capture so drawing buffer is guaranteed populated
    this.renderer.render(this.scene, this.camera);

    const src = this.renderer.domElement;
    const posterW = 1080;
    const posterH = 1350;
    const out = document.createElement('canvas');
    out.width = posterW;
    out.height = posterH;
    const ctx = out.getContext('2d')!;

    const look = getStudioLookById(this.studioLookId);
    ctx.fillStyle = look.bgHex;
    ctx.fillRect(0, 0, posterW, posterH);

    // Center-crop live 3D WebGL render cleanly into 4:5 editorial campaign frame
    const srcAspect = src.width / Math.max(1, src.height);
    const dstAspect = posterW / posterH;
    let drawW = posterW;
    let drawH = posterH;
    let dx = 0;
    let dy = 0;
    if (srcAspect > dstAspect) {
      drawW = posterH * srcAspect;
      dx = (posterW - drawW) * 0.5;
    } else {
      drawH = posterW / srcAspect;
      dy = (posterH - drawH) * 0.5;
    }
    ctx.drawImage(src, dx, dy, drawW, drawH);

    // Editorial top & bottom soft dark scrim for crisp campaign typography
    const topGrad = ctx.createLinearGradient(0, 0, 0, 220);
    topGrad.addColorStop(0, 'rgba(14, 16, 18, 0.72)');
    topGrad.addColorStop(1, 'rgba(14, 16, 18, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, posterW, 220);

    const botGrad = ctx.createLinearGradient(0, posterH - 290, 0, posterH);
    botGrad.addColorStop(0, 'rgba(14, 16, 18, 0)');
    botGrad.addColorStop(1, 'rgba(14, 16, 18, 0.88)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, posterH - 290, posterW, 290);

    ctx.fillStyle = '#F5F1EC';
    ctx.font = '600 28px "Inter", sans-serif';
    ctx.fillText((meta.brandName || 'ATELIER FORM').toUpperCase(), 64, 88);

    ctx.font = '500 50px "Georgia", serif';
    ctx.fillText(meta.productName, 64, posterH - 140);

    ctx.fillStyle = '#D0C9C3';
    ctx.font = '400 24px "Inter", sans-serif';
    ctx.fillText(`${meta.price}  ·  ${meta.sizeNote}`, 64, posterH - 92);

    ctx.fillStyle = '#A8A19B';
    ctx.font = '400 20px "Inter", sans-serif';
    ctx.fillText(meta.tagline, 64, posterH - 54);

    return out.toDataURL('image/png');
  }

  // ===========================================================================
  // 3D PHYSICAL RAYCAST TOUCH POINTER HANDLING
  // ===========================================================================

  private bindPointerEvents(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.interactionMode !== 'touch' || e.button !== 0) {
      return;
    }
    const activeSolver = this.customGltf ? this.customXpbdSolver : this.xpbdSolver;
    if (!activeSolver) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.set(
      ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
    );

    _raycaster.setFromCamera(_ndc, this.camera);
    const hits = _raycaster.intersectObjects(this.raycastTargets, false);
    if (hits.length === 0) return;

    const hit = hits[0];
    // Convert hit point & face normal into character local space
    _invCharacterMat.copy(this.characterRoot.matrixWorld).invert();
    this.lastTouchHitLocal.copy(hit.point).applyMatrix4(_invCharacterMat);

    // Only capture pointer as soft-tissue touch when hitting bust, hip, or glute regions (not head/feet)
    const yHit = this.lastTouchHitLocal.y;
    if (yHit < 0.62 || yHit > 1.36) {
      return;
    }

    if (hit.face) {
      _normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      this.lastTouchNormalLocal.copy(hit.face.normal).applyMatrix3(_normalMatrix).normalize();
    } else {
      this.lastTouchNormalLocal.set(0, 0, this.lastTouchHitLocal.z >= 0 ? 1 : -1);
    }

    // Identify soft-tissue region directly from 3D anatomical coordinates
    let regionCode = REGION_CODE.hip;
    if (yHit > 1.08 && this.lastTouchHitLocal.z > 0.02) {
      regionCode = this.lastTouchHitLocal.x < 0 ? REGION_CODE.leftBust : REGION_CODE.rightBust;
    } else if (yHit <= 0.96 && this.lastTouchHitLocal.z < -0.02) {
      regionCode = this.lastTouchHitLocal.x < 0 ? REGION_CODE.leftGlute : REGION_CODE.rightGlute;
    }

    this.activeTouchPointerId = e.pointerId;
    this.lastPointerClientX = e.clientX;
    this.lastPointerClientY = e.clientY;
    this.lastPointerTime = performance.now();
    this.lastReleaseVelLocal.set(0, 0, 0);
    this.controls.enabled = false;

    activeSolver.beginTouch3D(
      [this.lastTouchHitLocal.x, this.lastTouchHitLocal.y, this.lastTouchHitLocal.z],
      [this.lastTouchNormalLocal.x, this.lastTouchNormalLocal.y, this.lastTouchNormalLocal.z],
      regionCode,
      0.09,
    );
    this.testCount++;
    this.callbacks.onImpulseTriggered?.();
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.activeTouchPointerId === null || e.pointerId !== this.activeTouchPointerId) return;
    const activeSolver = this.customGltf ? this.customXpbdSolver : this.xpbdSolver;
    if (!activeSolver) return;

    const now = performance.now();
    const dtSec = Math.max(0.008, (now - this.lastPointerTime) / 1000);
    const dxPx = e.clientX - this.lastPointerClientX;
    const dyPx = e.clientY - this.lastPointerClientY;
    this.lastPointerClientX = e.clientX;
    this.lastPointerClientY = e.clientY;
    this.lastPointerTime = now;

    // Convert screen drag delta to physical world meters along camera right & up axes
    const dist = this.camera.position.distanceTo(this.controls.target);
    const metersPerPixel = (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5))) /
      Math.max(1, this.container.clientHeight);

    _camRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    _camUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();

    const dragScale = 0.62;
    _v3B
      .copy(_camRight)
      .multiplyScalar(dxPx * metersPerPixel * dragScale)
      .addScaledVector(_camUp, -dyPx * metersPerPixel * dragScale);

    // Track release velocity smoothly
    this.lastReleaseVelLocal.lerp(_v3C.copy(_v3B).divideScalar(dtSec), 0.35);

    activeSolver.updateTouch3D(
      [this.lastTouchHitLocal.x, this.lastTouchHitLocal.y, this.lastTouchHitLocal.z],
      [this.lastTouchNormalLocal.x, this.lastTouchNormalLocal.y, this.lastTouchNormalLocal.z],
      [_v3B.x, _v3B.y, _v3B.z],
      0.92,
    );
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.activeTouchPointerId !== null && e.pointerId === this.activeTouchPointerId) {
      this.endActiveTouch();
    }
  };

  private endActiveTouch(): void {
    this.activeTouchPointerId = null;
    this.controls.enabled = true;
    const activeSolver = this.customGltf ? this.customXpbdSolver : this.xpbdSolver;
    if (activeSolver) {
      activeSolver.releaseTouch3D([
        this.lastReleaseVelLocal.x,
        this.lastReleaseVelLocal.y,
        this.lastReleaseVelLocal.z,
      ]);
      this.callbacks.onStabilityUpdate?.(activeSolver.getLiveStabilityScore(), this.testCount);
    }
  }

  // ===========================================================================
  // RENDER & SIMULATION LOOP (GPU rAF vs Software WebGL fenceSync afterDraw)
  // ===========================================================================

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 90);
    }
  }

  private tick(): void {
    if (this.disposed) return;

    const now = performance.now();
    const dt = clamp((now - this.lastFrameTimestamp) / 1000, 1 / 240, 1 / 20);
    this.lastFrameTimestamp = now;

    this.stepCameraTransitions(dt);
    this.controls.update();
    this.syncCameraDerivedState(dt);
    this.stepMorphAndAnimation(dt);
    this.projectHotspotsToScreen();

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  }

  private stepCameraTransitions(dt: number): void {
    if (
      this.targetOrbitAzimuth === null &&
      this.targetCamDistance === null &&
      this.targetLookY === null
    ) {
      return;
    }

    const offset = _v3A.copy(this.camera.position).sub(this.controls.target);
    const curDist = offset.length();
    const curAz = Math.atan2(offset.x, offset.z);
    const curPolar = Math.acos(clamp(offset.y / Math.max(0.001, curDist), -1, 1));

    let nextAz = curAz;
    if (this.targetOrbitAzimuth !== null) {
      // Shortest angular path around 360° circle
      let diff = this.targetOrbitAzimuth - curAz;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) < 0.006) {
        nextAz = this.targetOrbitAzimuth;
        this.targetOrbitAzimuth = null;
      } else {
        nextAz = curAz + diff * (1 - Math.exp(-9.5 * dt));
      }
    }

    let nextDist = curDist;
    if (this.targetCamDistance !== null) {
      if (Math.abs(this.targetCamDistance - curDist) < 0.005) {
        nextDist = this.targetCamDistance;
        this.targetCamDistance = null;
      } else {
        nextDist = THREE.MathUtils.damp(curDist, this.targetCamDistance, 8.5, dt);
      }
    }

    if (this.targetLookY !== null) {
      if (Math.abs(this.targetLookY - this.controls.target.y) < 0.003) {
        this.controls.target.y = this.targetLookY;
        this.targetLookY = null;
      } else {
        this.controls.target.y = THREE.MathUtils.damp(
          this.controls.target.y,
          this.targetLookY,
          8.5,
          dt,
        );
      }
    }

    const sinP = Math.sin(curPolar);
    this.camera.position.set(
      this.controls.target.x + nextDist * sinP * Math.sin(nextAz),
      this.controls.target.y + nextDist * Math.cos(curPolar),
      this.controls.target.z + nextDist * sinP * Math.cos(nextAz),
    );
  }

  private syncCameraDerivedState(dt: number): void {
    const offset = _v3A.copy(this.camera.position).sub(this.controls.target);
    const az = Math.atan2(offset.x, offset.z);

    // Track 360° orbit yaw angular acceleration for natural rotational inertia
    let dAz = az - this.lastCameraAzimuth;
    while (dAz > Math.PI) dAz -= Math.PI * 2;
    while (dAz < -Math.PI) dAz += Math.PI * 2;
    this.lastCameraAzimuth = az;

    const yawVel = clamp(dAz / Math.max(0.008, dt), -8, 8);
    const yawAccel = clamp((yawVel - this.lastYawVelocity) / Math.max(0.008, dt), -18, 18);
    this.lastYawVelocity = yawVel;

    // Subtle rotational inertia when spinning character briskly
    if (Math.abs(yawAccel) > 1.8 && this.targetOrbitAzimuth === null) {
      this.pendingAccelX += clamp(yawAccel * 0.08, -1.8, 1.8);
    }

    // Auto-sync Front/Back UI indicator when user orbits manually past ±95°
    const absAz = Math.abs(az);
    if (this.targetOrbitAzimuth === null) {
      if (absAz > Math.PI * 0.54 && this.viewSide !== 'back') {
        this.viewSide = 'back';
        this.callbacks.onViewSideSwiped?.('back');
      } else if (absAz < Math.PI * 0.46 && this.viewSide !== 'front') {
        this.viewSide = 'front';
        this.callbacks.onViewSideSwiped?.('front');
      }
    }

    this.emitZoomIfChanged();
  }

  private emitZoomIfChanged(): void {
    const dist = this.camera.position.distanceTo(this.controls.target);
    const zoom = clamp(this.baseCameraDistance / Math.max(0.5, dist), 0.65, 2.8);
    if (Math.abs(zoom - this.lastReportedZoom) > 0.04) {
      this.lastReportedZoom = zoom;
      this.callbacks.onZoomChange?.(zoom);
    }
  }

  private stepMorphAndAnimation(dt: number): void {
    this.motionClock += dt;

    // 1. Update custom GLB skeletal AnimationMixer if loaded
    if (this.customGltf?.mixer) {
      this.customGltf.mixer.update(dt);
    }

    // 2. Smoothly damp 3D volumetric body morphs (S..2XL & Bust/Hip fine sliders)
    const morphRate = 9.0;
    const dSize = Math.abs(this.targetMorph.sizeDelta - this.currentMorph.sizeDelta);
    const dBust = Math.abs(this.targetMorph.bustDelta - this.currentMorph.bustDelta);
    const dHip = Math.abs(this.targetMorph.hipDelta - this.currentMorph.hipDelta);
    const dWaist = Math.abs(this.targetMorph.waistDelta - this.currentMorph.waistDelta);
    const dThigh = Math.abs(this.targetMorph.thighDelta - this.currentMorph.thighDelta);
    const isMorphing = dSize + dBust + dHip + dWaist + dThigh > 0.0008;

    if (isMorphing) {
      this.currentMorph.sizeDelta = THREE.MathUtils.damp(
        this.currentMorph.sizeDelta,
        this.targetMorph.sizeDelta,
        morphRate,
        dt,
      );
      this.currentMorph.bustDelta = THREE.MathUtils.damp(
        this.currentMorph.bustDelta,
        this.targetMorph.bustDelta,
        morphRate,
        dt,
      );
      this.currentMorph.hipDelta = THREE.MathUtils.damp(
        this.currentMorph.hipDelta,
        this.targetMorph.hipDelta,
        morphRate,
        dt,
      );
      this.currentMorph.waistDelta = THREE.MathUtils.damp(
        this.currentMorph.waistDelta,
        this.targetMorph.waistDelta,
        morphRate,
        dt,
      );
      this.currentMorph.thighDelta = THREE.MathUtils.damp(
        this.currentMorph.thighDelta,
        this.targetMorph.thighDelta,
        morphRate,
        dt,
      );

      applyBodyMorph3D(this.bodyData, this.currentMorph, this.morphedRestPositions);
      // Copy rigid vertices immediately, let XPBD smoothly track active soft-tissue vertices
      for (let i = 0; i < this.bodyData.regionIds.length; i++) {
        if (this.bodyData.regionIds[i] === REGION_CODE.rigid) {
          const k = i * 3;
          this.bodyData.positions[k] = this.morphedRestPositions[k];
          this.bodyData.positions[k + 1] = this.morphedRestPositions[k + 1];
          this.bodyData.positions[k + 2] = this.morphedRestPositions[k + 2];
        }
      }
      this.xpbdSolver.syncMorphedRestPositions(this.morphedRestPositions, false);
      this.landmarks = computeMorphedLandmarks(this.currentMorph);
      this.applyMorphsToCustomGltf();
    }

    // 3. Gait / Breathing Skeletal Motion -> Newtonian Acceleration fed into XPBD Soft-Body Solver
    let gaitY = 0;
    let gaitX = 0;
    let hipRoll = 0;
    let torsoYaw = 0;

    if (this.motionMode === 'walk') {
      const w = this.motionClock * Math.PI * 2 * 1.48;
      gaitY = Math.abs(Math.sin(w)) * 0.015;
      gaitX = Math.sin(w) * 0.012;
      hipRoll = Math.sin(w) * 0.022;
      torsoYaw = Math.cos(w) * 0.032;
    } else if (this.motionMode === 'stride') {
      const w = this.motionClock * Math.PI * 2 * 2.18;
      gaitY = Math.abs(Math.sin(w)) * 0.026;
      gaitX = Math.sin(w) * 0.018;
      hipRoll = Math.sin(w) * 0.032;
      torsoYaw = Math.cos(w) * 0.048;
    } else {
      // Subtle calm studio breathing & natural poise
      const breath = Math.sin(this.motionClock * 1.45);
      gaitY = breath * 0.0018;
      torsoYaw = Math.sin(this.motionClock * 0.55) * 0.008;
    }

    this.characterRoot.position.set(gaitX, Math.max(0, gaitY), 0);
    this.characterRoot.rotation.set(0, torsoYaw, hipRoll);

    // Derive physical linear & angular yaw acceleration (d^2/dt^2) from gait/turn motion
    const velY = (gaitY - this.prevGaitY) / dt;
    const velX = (gaitX - this.prevGaitX) / dt;
    const accY = clamp((velY - this.prevGaitVelY) / dt, -14, 14);
    const accX = clamp((velX - this.prevGaitVelX) / dt, -10, 10);
    const torsoYawVel = (torsoYaw - this.prevTorsoYaw) / dt;
    const torsoYawAccel = clamp((torsoYawVel - this.prevTorsoYawVel) / dt, -14, 14);

    this.prevGaitY = gaitY;
    this.prevGaitX = gaitX;
    this.prevGaitVelY = velY;
    this.prevGaitVelX = velX;
    this.prevTorsoYaw = torsoYaw;
    this.prevTorsoYawVel = torsoYawVel;

    const totalAx = accX + this.pendingAccelX;
    const totalAy = accY + this.pendingAccelY;
    const totalAz = this.pendingAccelZ;
    // Exponentially decay transient shake acceleration
    const decay = Math.exp(-8.5 * dt);
    this.pendingAccelX *= decay;
    this.pendingAccelY *= decay;
    this.pendingAccelZ *= decay;

    // 4. Advance 3D XPBD Soft-Body Solver & Coupled 3D Garment Cloth Solver
    // Mobile tier runs at a clean 30 Hz physics budget (1 substep); desktop runs at 60 Hz (2 substeps).
    let simDt = dt;
    let shouldStepSim = true;
    if (this.isMobileTier && !this.isSoftwareGl && this.activeTouchPointerId === null && !isMorphing) {
      this.mobileSimAccum += dt;
      if (this.mobileSimAccum < 1 / 32) {
        shouldStepSim = false;
      } else {
        simDt = Math.min(this.mobileSimAccum, 1 / 20);
        this.mobileSimAccum = 0;
      }
    }

    const simStart = performance.now();

    if (!this.customGltf && shouldStepSim) {
      const substeps = this.isSoftwareGl || this.isMobileTier ? 1 : 2;
      const updated = this.xpbdSolver.step(
        {
          dt: simDt,
          bodyAccel: [totalAx, totalAy, totalAz],
          yawAccel: torsoYawAccel,
          substeps,
        },
        this.bodyData.positions,
        this.bodyData.normals,
      );

      if (updated || isMorphing) {
        if (isMorphing) {
          recomputeMeshNormals(
            this.bodyData.positions,
            this.bodyData.indices,
            this.bodyData.normals,
          );
          this.rebuildStrapsAndHardware();
        } else {
          // Keep 3D metallic clasp & front gore charm dynamically locked to moving soft tissue!
          this.syncHardwareToLiveBody();
        }
        stitchTorsoSeamNormals(
          this.bodyData.normals,
          this.bodyData.torsoRings,
          this.bodyData.torsoCols,
        );
        (this.bodyGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (this.bodyGeometry.attributes.normal as THREE.BufferAttribute).needsUpdate = true;

        if (this.clothSolver) {
          this.clothSolver.step(
            this.bodyData.positions,
            this.bodyData.normals,
            simDt,
            this.fabricMaterialId,
          );
          this.markGarmentBuffersDirty();
        }
      }
      this.lastSimStepMs = performance.now() - simStart;
    } else if (this.customGltf && this.customXpbdSolver && shouldStepSim) {
      const bodyMesh = this.customGltf.primaryBodyMesh;
      const geo = bodyMesh.geometry;
      const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
      const normAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
      if (posAttr && posAttr.array instanceof Float32Array) {
        const substeps = this.isSoftwareGl || this.isMobileTier ? 1 : 2;
        const updated = this.customXpbdSolver.step(
          {
            dt: simDt,
            bodyAccel: [totalAx, totalAy, totalAz],
            yawAccel: torsoYawAccel,
            substeps,
          },
          posAttr.array,
          normAttr && normAttr.array instanceof Float32Array ? normAttr.array : undefined,
        );
        if (updated) {
          posAttr.needsUpdate = true;
          if (normAttr) normAttr.needsUpdate = true;

          // Keep conformed BIKINI 3D outfits & hardware synced to live GLB XPBD deformation
          if (
            this.customConformedSurface &&
            this.customRootPosScratch &&
            this.clothSolver &&
            this.garmentGroup.visible
          ) {
            bodyMesh.updateMatrixWorld();
            _invCharacterMat.copy(this.characterRoot.matrixWorld).invert();
            // Transform local mesh vertices into characterRoot space cleanly
            const relMat = _invCharacterMat.multiply(bodyMesh.matrixWorld);
            const raw = posAttr.array;
            const out = this.customRootPosScratch;
            const e = relMat.elements;
            for (let i = 0; i < posAttr.count; i++) {
              const k = i * 3;
              const x = raw[k];
              const y = raw[k + 1];
              const z = raw[k + 2];
              out[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
              out[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
              out[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
            }
            syncConformedSurfaceFromLiveGltf(this.customConformedSurface, out);
            this.clothSolver.step(
              this.customConformedSurface.positions,
              this.customConformedSurface.normals,
              simDt,
              this.fabricMaterialId,
            );
            this.syncHardwareToLiveBody();
            this.markGarmentBuffersDirty();
          }
        }
      }
      this.lastSimStepMs = performance.now() - simStart;
    }

    // Throttled live support stability readout (<= 6 Hz, never 60 Hz React setState!)
    const liveSolver = this.customXpbdSolver ?? this.xpbdSolver;
    this.stabilityEmitTimer += dt;
    if (this.stabilityEmitTimer > 0.18) {
      this.stabilityEmitTimer = 0;
      const score = liveSolver.getLiveStabilityScore();
      if (score !== this.lastReportedStability) {
        this.lastReportedStability = score;
        this.callbacks.onStabilityUpdate?.(score, this.testCount);
      }
    }
  }

  private markGarmentBuffersDirty(): void {
    for (const mesh of this.garmentPartMeshes) {
      (mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (mesh.geometry.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  private getLandmarkForHotspot(id: HotspotZoneId): [number, number, number] {
    switch (id) {
      case 'left-bust':
        return this.landmarks.leftBust;
      case 'right-bust':
        return this.landmarks.rightBust;
      case 'waist-hip':
        return this.landmarks.waistHip;
      case 'left-glute':
        return this.landmarks.leftGlute;
      case 'right-glute':
        return this.landmarks.rightGlute;
      case 'back-band':
        return this.landmarks.backBand;
    }
  }

  /**
   * Projects live 3D anatomical landmarks into viewport screen pixels for HotspotOverlay,
   * automatically hiding back-facing hotspots cleanly via camera-normal dot product.
   */
  private projectHotspotsToScreen(): void {
    if (!this.hotspotUpdater) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;

    this.characterRoot.updateMatrixWorld();
    const ids: HotspotZoneId[] = [
      'left-bust',
      'right-bust',
      'waist-hip',
      'left-glute',
      'right-glute',
      'back-band',
    ];

    const out: HotspotScreenPosition[] = [];
    for (const id of ids) {
      const lm = this.getLandmarkForHotspot(id);
      const isBack = id === 'left-glute' || id === 'right-glute' || id === 'back-band';

      _v3A.set(lm[0], lm[1], lm[2]).applyMatrix4(this.characterRoot.matrixWorld);
      // Outward anatomical hemisphere direction
      _v3B
        .set(0, 0, isBack ? -1 : 1)
        .transformDirection(this.characterRoot.matrixWorld);
      _camDir.copy(this.camera.position).sub(_v3A).normalize();
      const facingCamera = _v3B.dot(_camDir) > 0.08;

      _v3A.project(this.camera);
      const sx = (_v3A.x * 0.5 + 0.5) * width;
      const sy = (-_v3A.y * 0.5 + 0.5) * height;
      const inBounds =
        facingCamera && _v3A.z < 1 && sx >= 12 && sx <= width - 12 && sy >= 56 && sy <= height - 64;

      out.push({ id, x: sx, y: sy, visible: inBounds });
    }

    this.hotspotUpdater(out);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.applyCameraPreset(this.cameraAngle);
    this.projectHotspotsToScreen();
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);

    this.controls.dispose();
    this.bodyGeometry.dispose();
    this.headBundle.dispose();
    this.skinBundle.dispose();
    this.garmentMaterials.dispose();
    this.gltfLoader.dispose();
    for (const tex of this.envTextureCache.values()) {
      tex.dispose();
    }
    this.envTextureCache.clear();

    this.disposeGroupResources(this.garmentGroup);
    if (this.hairGroup) this.disposeGroupResources(this.hairGroup);
    if (this.customGltf) this.disposeGroupResources(this.customGltf.root);
    this.disposeGroupResources(this.plinthGroup);
    this.floorMesh.geometry.dispose();
    (this.floorMesh.material as THREE.Material).dispose();

    this.renderer.dispose();
    if (el.parentElement === this.container) {
      this.container.removeChild(el);
    }
  }
}
