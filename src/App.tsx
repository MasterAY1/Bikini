/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut } from 'lucide-react';
import { BottomDock } from './components/BottomDock';
import { CampaignModal } from './components/CampaignModal';
import { HotspotOverlay } from './components/HotspotOverlay';
import { TopBar } from './components/TopBar';
import {
  BODY_SIZES,
  computeInteractiveModelFit,
  formatDisplayPrice,
  getBodySizeById,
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
} from './data/catalog';
import type { HotspotScreenPosition, StageHotspotSpec } from './engine/hotspots';
import {
  createShakeDetectorState,
  processAccelSample,
  requestPhoneShakePermission,
  type ShakePermissionStatus,
} from './engine/shakeSensor';
import { downloadBlenderMpfb2Kit } from './engine/blenderExportKit';
import { playStudioTone } from './engine/sound';
import { StudioModelStage, type StageInteractionMode } from './scene/StudioModelStage';

const CAMPAIGN_STORAGE_KEY = 'atelier-form-campaign-v3';
const SAVED_LOOKS_KEY = 'atelier-form-saved-looks-v3';

const DEFAULT_CAMPAIGN: CampaignConfig = {
  brandName: 'ATELIER FORM',
  collectionTagline: 'Sculpted Intimates & Resort Swimwear — S to 2XL',
  priceOverride: '',
  showWaistbandLogo: true,
  bandStyle: 'jacquard',
};

function loadSavedCampaign(): CampaignConfig {
  try {
    const raw = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
    if (!raw) return DEFAULT_CAMPAIGN;
    const parsed = JSON.parse(raw) as Partial<CampaignConfig>;
    return {
      brandName:
        typeof parsed.brandName === 'string' ? parsed.brandName : DEFAULT_CAMPAIGN.brandName,
      collectionTagline:
        typeof parsed.collectionTagline === 'string'
          ? parsed.collectionTagline
          : DEFAULT_CAMPAIGN.collectionTagline,
      priceOverride: typeof parsed.priceOverride === 'string' ? parsed.priceOverride : '',
      showWaistbandLogo:
        typeof parsed.showWaistbandLogo === 'boolean' ? parsed.showWaistbandLogo : true,
      bandStyle:
        parsed.bandStyle === 'centered' || parsed.bandStyle === 'bold'
          ? parsed.bandStyle
          : 'jacquard',
    };
  } catch {
    return DEFAULT_CAMPAIGN;
  }
}

function loadSavedCount(): number {
  try {
    const raw = window.localStorage.getItem(SAVED_LOOKS_KEY);
    if (!raw) return 0;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.length : 0;
  } catch {
    return 0;
  }
}

export default function App() {
  const [styleId, setStyleId] = useState<GarmentStyleId>('sculpt');
  const [outfitId, setOutfitId] = useState<OutfitId>('signature');
  const [viewSide, setViewSide] = useState<ViewSide>('front');
  const [interactionMode, setInteractionMode] = useState<StageInteractionMode>('touch');
  const [showHotspots, setShowHotspots] = useState<boolean>(true);
  const [underwearCutId, setUnderwearCutId] = useState<UnderwearCutId>('cheeky');
  const [fabricMaterialId, setFabricMaterialId] = useState<FabricMaterialId>('lace');
  const [fabricColorId, setFabricColorId] = useState<FabricColorId>('original');
  const [bodySizeId, setBodySizeId] = useState<BodySizeId>('L');
  const [sizeValue, setSizeValue] = useState<number>(2);
  const [bustFine, setBustFine] = useState<number>(0);
  const [hipFine, setHipFine] = useState<number>(0);
  const [studioLookId, setStudioLookId] = useState<StudioLookId>('noir');
  const [motionMode, setMotionMode] = useState<MotionModeId>('still');
  const [cameraAngle, setCameraAngle] = useState<CameraAngleId>('front');
  const [liveZoom, setLiveZoom] = useState<number>(1.0);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [campaign, setCampaign] = useState<CampaignConfig>(() => loadSavedCampaign());
  const [savedCount, setSavedCount] = useState<number>(() => loadSavedCount());
  const [liveStability, setLiveStability] = useState<number>(84);
  const [testCount, setTestCount] = useState<number>(0);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [shakeStatus, setShakeStatus] = useState<ShakePermissionStatus>('idle');
  const [customGltfName, setCustomGltfName] = useState<string | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<StudioModelStage | null>(null);
  const hotspotUpdaterRef = useRef<((positions: HotspotScreenPosition[]) => void) | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const shakeDetectorRef = useRef(createShakeDetectorState());
  const passiveOrbitSyncRef = useRef(false);
  soundEnabledRef.current = soundEnabled;

  const activeStyle = useMemo(() => getGarmentById(styleId), [styleId]);
  const activeOutfit = useMemo(() => getOutfitById(outfitId), [outfitId]);
  const activeCut = useMemo(() => getUnderwearCutById(underwearCutId), [underwearCutId]);
  const activeMaterial = useMemo(() => getFabricMaterialById(fabricMaterialId), [fabricMaterialId]);
  const activeColor = useMemo(() => getFabricColorById(fabricColorId), [fabricColorId]);
  const activeFit = useMemo(
    () => computeInteractiveModelFit(activeStyle, sizeValue, bustFine, hipFine),
    [activeStyle, sizeValue, bustFine, hipFine],
  );
  const activeBodySize = activeFit.nearestSize;
  const activeLook = useMemo(() => getStudioLookById(studioLookId), [studioLookId]);
  const displayPrice = useMemo(
    () => formatDisplayPrice(activeStyle, campaign.priceOverride, activeOutfit),
    [activeStyle, campaign.priceOverride, activeOutfit],
  );

  const activeHeadline = useMemo(() => {
    if (outfitId === 'signature') {
      return `${activeStyle.braType} & ${activeCut.name}`;
    }
    return `${activeOutfit.braType} & ${activeOutfit.pantyType}`;
  }, [outfitId, activeStyle.braType, activeCut.name, activeOutfit.braType, activeOutfit.pantyType]);

  const registerHotspotUpdater = useCallback(
    (updater: ((positions: HotspotScreenPosition[]) => void) | null) => {
      hotspotUpdaterRef.current = updater;
      stageRef.current?.setHotspotPositionUpdater(updater);
    },
    [],
  );

  // Mount isolated volumetric 3D WebGL stage once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const stage = new StudioModelStage(
      mount,
      {
        styleId,
        outfitId,
        viewSide,
        underwearCutId,
        fabricMaterialId,
        fabricColorId,
        bodySizeId,
        sizeValue,
        bustFine,
        hipFine,
        studioLookId,
        motionMode,
        cameraAngle,
        campaign,
      },
      {
        onStabilityUpdate: (stability, count) => {
          setLiveStability(stability);
          setTestCount(count);
        },
        onImpulseTriggered: () => {
          playStudioTone('impulse', soundEnabledRef.current);
        },
        onViewSideSwiped: (nextSide) => {
          passiveOrbitSyncRef.current = true;
          setViewSide(nextSide);
        },
        onZoomChange: (zoom) => {
          setLiveZoom(zoom);
        },
      },
    );

    stageRef.current = stage;
    if (hotspotUpdaterRef.current) {
      stage.setHotspotPositionUpdater(hotspotUpdaterRef.current);
    }

    return () => {
      stage.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    stageRef.current?.setStyle(styleId);
  }, [styleId]);

  useEffect(() => {
    stageRef.current?.setOutfit(outfitId);
  }, [outfitId]);

  useEffect(() => {
    if (passiveOrbitSyncRef.current) {
      passiveOrbitSyncRef.current = false;
      return;
    }
    stageRef.current?.setViewSide(viewSide, true);
  }, [viewSide]);

  useEffect(() => {
    stageRef.current?.setInteractionMode(interactionMode);
  }, [interactionMode]);

  useEffect(() => {
    stageRef.current?.setUnderwearCut(underwearCutId);
  }, [underwearCutId]);

  useEffect(() => {
    stageRef.current?.setFabricMaterial(fabricMaterialId);
  }, [fabricMaterialId]);

  useEffect(() => {
    stageRef.current?.setFabricColor(fabricColorId);
  }, [fabricColorId]);

  useEffect(() => {
    stageRef.current?.setInteractiveFit(sizeValue, bustFine, hipFine, bodySizeId, false);
  }, [sizeValue, bustFine, hipFine, bodySizeId]);

  useEffect(() => {
    stageRef.current?.setCampaign(campaign);
  }, [campaign]);

  useEffect(() => {
    stageRef.current?.applyStudioLook(studioLookId);
  }, [studioLookId]);

  useEffect(() => {
    stageRef.current?.setMotionMode(motionMode);
  }, [motionMode]);

  // Real phone accelerometer shake sensor (high-pass gravity filtered)
  useEffect(() => {
    const handleMotion = (event: DeviceMotionEvent) => {
      const linear = event.acceleration;
      const withGravity = event.accelerationIncludingGravity;
      const useLinear = Boolean(
        linear && (linear.x !== null || linear.y !== null || linear.z !== null),
      );
      const src = useLinear ? linear : withGravity;
      if (!src) return;

      const result = processAccelSample(
        shakeDetectorRef.current,
        {
          x: src.x ?? 0,
          y: src.y ?? 0,
          z: src.z ?? 0,
          timestamp: performance.now(),
        },
        {
          includesGravity: !useLinear,
          threshold: useLinear ? 2.8 : 3.4,
          cooldownMs: 110,
        },
      );

      if (result.triggered) {
        stageRef.current?.applyShakeAcceleration(result.ax, result.ay);
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, []);

  // Keyboard shortcuts: H toggles dock, B flips Front/Back, M toggles hotspots, +/-/0 zoom, Space impulse
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'm' || e.key === 'M') {
        setShowHotspots((prev) => !prev);
      } else if (e.key === 'b' || e.key === 'B') {
        setViewSide((prev) => (prev === 'front' ? 'back' : 'front'));
      } else if (e.key === '=' || e.key === '+') {
        stageRef.current?.zoomBy(0.8);
      } else if (e.key === '-') {
        stageRef.current?.zoomBy(1.25);
      } else if (e.key === '0') {
        stageRef.current?.resetZoom();
      } else if (e.code === 'Space' && !campaignOpen) {
        e.preventDefault();
        stageRef.current?.triggerBounceTest(1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [campaignOpen]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? '' : prev));
    }, 2400);
  }, []);

  /**
   * Switching models keeps the currently selected underwear outfit so every model can wear
   * every bra, panty, and beachwear type seamlessly!
   */
  const handleSelectStyle = useCallback(
    (nextId: GarmentStyleId) => {
      const next = getGarmentById(nextId);
      setStyleId(nextId);
      if (outfitId === 'signature') {
        setUnderwearCutId(next.defaultCut);
        setFabricMaterialId(next.defaultFabric);
        setLiveStability(next.supportScore);
      }
      playStudioTone('switch', soundEnabledRef.current);
      flashNotice(
        outfitId === 'signature'
          ? `Model: ${next.modelFirstName} · Signature Set`
          : `Model: ${next.modelFirstName} wearing ${activeOutfit.shortLabel}`,
      );
    },
    [outfitId, activeOutfit.shortLabel, flashNotice],
  );

  /**
   * Switching underwear outfit dresses the CURRENT model without swapping the woman!
   */
  const handleSelectOutfit = useCallback(
    (nextOutfitId: OutfitId) => {
      const next = getOutfitById(nextOutfitId);
      setOutfitId(nextOutfitId);
      if (nextOutfitId === 'signature') {
        setUnderwearCutId(activeStyle.defaultCut);
        setFabricMaterialId(activeStyle.defaultFabric);
        setLiveStability(activeStyle.supportScore);
        flashNotice(`${activeStyle.modelFirstName} · Studio Signature Set`);
      } else {
        setUnderwearCutId(next.cutId);
        setFabricMaterialId(next.defaultFabric);
        setLiveStability(next.supportScore);
        flashNotice(`${activeStyle.modelFirstName} · ${next.name}`);
      }
      playStudioTone('switch', soundEnabledRef.current);
    },
    [activeStyle, flashNotice],
  );

  const handleHotspotTap = useCallback(
    (spec: StageHotspotSpec) => {
      stageRef.current?.triggerHotspotTouch(spec);
      flashNotice(`${spec.label} · ${spec.physicsCue}`);
    },
    [flashNotice],
  );

  const handleHotspotDragStart = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, spec: StageHotspotSpec) => {
      stageRef.current?.startHotspotDrag(e.clientX, e.clientY, e.pointerId, spec);
    },
    [],
  );

  const handleSelectFabricMaterial = useCallback(
    (matId: FabricMaterialId) => {
      const mat = getFabricMaterialById(matId);
      setFabricMaterialId(matId);
      playStudioTone('switch', soundEnabledRef.current);
      flashNotice(`${mat.label} · ${mat.subtitle}`);
    },
    [flashNotice],
  );

  const handleSelectFabricColor = useCallback(
    (colId: FabricColorId) => {
      const col = getFabricColorById(colId);
      setFabricColorId(colId);
      playStudioTone('switch', soundEnabledRef.current);
      flashNotice(`Color: ${col.label}`);
    },
    [flashNotice],
  );

  const handleSelectBodySize = useCallback(
    (nextSizeId: BodySizeId) => {
      const spec = getBodySizeById(nextSizeId);
      setBodySizeId(nextSizeId);
      setSizeValue(spec.sizeIndex);
      setBustFine(0);
      setHipFine(0);
      stageRef.current?.setInteractiveFit(spec.sizeIndex, 0, 0, nextSizeId, true);
      playStudioTone('switch', soundEnabledRef.current);
      flashNotice(`Size ${spec.label} (${spec.subtitle}) · ${spec.measurements}`);
    },
    [flashNotice],
  );

  const handleChangeSizeValue = useCallback((val: number) => {
    const clamped = Math.max(0, Math.min(BODY_SIZES.length - 1, val));
    const nearest = BODY_SIZES[Math.round(clamped)] ?? BODY_SIZES[2];
    setSizeValue(clamped);
    setBodySizeId(nearest.id);
  }, []);

  const handleResetCustomFit = useCallback(() => {
    const spec = getBodySizeById(bodySizeId);
    setBustFine(0);
    setHipFine(0);
    setSizeValue(spec.sizeIndex);
    stageRef.current?.setInteractiveFit(spec.sizeIndex, 0, 0, bodySizeId, true);
    flashNotice(`Reset to Size ${spec.label} (${spec.subtitle})`);
  }, [bodySizeId, flashNotice]);

  const handleToggleViewSide = useCallback(() => {
    setViewSide((prev) => {
      const next = prev === 'front' ? 'back' : 'front';
      playStudioTone('switch', soundEnabledRef.current);
      return next;
    });
  }, []);

  const handleUpdateCampaign = useCallback((next: CampaignConfig) => {
    setCampaign(next);
    try {
      window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleSelectCameraAngle = useCallback((angle: CameraAngleId) => {
    setCameraAngle(angle);
    stageRef.current?.applyCameraPreset(angle);
    playStudioTone('switch', soundEnabledRef.current);
  }, []);

  const handleTriggerBounce = useCallback(() => {
    stageRef.current?.triggerBounceTest(1);
  }, []);

  const handleTriggerPhoneShake = useCallback(() => {
    stageRef.current?.triggerPhoneShake();
    flashNotice('Phone shake test triggered');
  }, [flashNotice]);

  const handleEnablePhoneShake = useCallback(async () => {
    const status = await requestPhoneShakePermission();
    setShakeStatus(status);
    if (status === 'granted') {
      flashNotice('Phone shake active — shake your device!');
      stageRef.current?.triggerPhoneShake();
    } else if (status === 'denied') {
      flashNotice('Motion blocked — tap Shake button to simulate');
    } else {
      flashNotice('Tap Shake button to simulate motion');
    }
  }, [flashNotice]);

  const handleImportGltfFile = useCallback(
    async (file: File) => {
      if (!stageRef.current) return;
      try {
        const report = await stageRef.current.loadCustomGltfFile(file);
        setCustomGltfName(report.sourceName);
        playStudioTone('switch', soundEnabledRef.current);
        const extras: string[] = [];
        if (report.skinMeshes > 0) extras.push(`${report.skinMeshes} skin`);
        if (report.hairCardMeshes > 0) extras.push(`${report.hairCardMeshes} hair`);
        if (report.nativeGarmentMeshes > 0) extras.push(`${report.nativeGarmentMeshes} native outfit`);
        const suffix = extras.length > 0 ? ` · ${extras.join(', ')}` : '';
        flashNotice(
          `Loaded 3D GLB: ${report.sourceName} (${report.triangleCount.toLocaleString()} tris${suffix})`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to parse GLB file';
        flashNotice(`GLB import failed: ${msg}`);
      }
    },
    [flashNotice],
  );

  const handleDownloadBlenderKit = useCallback(() => {
    downloadBlenderMpfb2Kit();
    flashNotice('Downloaded Blender MPFB2 export script (bikini_mpfb2_export.py)');
  }, [flashNotice]);

  const handleResetReferenceModel = useCallback(() => {
    stageRef.current?.resetToReferenceModel();
    setCustomGltfName(null);
    playStudioTone('switch', soundEnabledRef.current);
    flashNotice('Restored studio 3D anatomical reference model');
  }, [flashNotice]);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleSaveLook = useCallback(() => {
    try {
      const existing = JSON.parse(window.localStorage.getItem(SAVED_LOOKS_KEY) || '[]');
      const list = Array.isArray(existing) ? existing : [];
      list.push({
        styleId,
        outfitId,
        viewSide,
        underwearCutId,
        fabricMaterialId,
        fabricColorId,
        bodySizeId,
        sizeValue,
        bustFine,
        hipFine,
        studioLookId,
        brandName: campaign.brandName,
        savedAt: Date.now(),
      });
      window.localStorage.setItem(SAVED_LOOKS_KEY, JSON.stringify(list));
      setSavedCount(list.length);
    } catch {
      setSavedCount((c) => c + 1);
    }
    playStudioTone('shutter', soundEnabledRef.current);
    flashNotice(`Saved ${activeStyle.modelFirstName} · ${activeOutfit.shortLabel}`);
  }, [
    styleId,
    outfitId,
    viewSide,
    underwearCutId,
    fabricMaterialId,
    fabricColorId,
    bodySizeId,
    sizeValue,
    bustFine,
    hipFine,
    studioLookId,
    campaign.brandName,
    activeStyle.modelFirstName,
    activeOutfit.shortLabel,
    flashNotice,
  ]);

  const handleExportPoster = useCallback(() => {
    if (!stageRef.current) return;
    const dataUrl = stageRef.current.exportCampaignPoster({
      brandName: campaign.brandName,
      productName: activeHeadline,
      sizeNote: `${activeStyle.modelFirstName} · ${activeMaterial.label} (${activeColor.label}) · ${activeBodySize.label} ${activeBodySize.subtitle} · ${viewSide === 'back' ? 'Back' : 'Front'}`,
      price: displayPrice,
      tagline: campaign.collectionTagline,
    });
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${(campaign.brandName || 'atelier-form').toLowerCase().replace(/\s+/g, '-')}-${styleId}-${outfitId}-${viewSide}.png`;
    link.click();
    playStudioTone('shutter', soundEnabledRef.current);
    flashNotice('Campaign poster exported as PNG');
  }, [
    campaign,
    activeHeadline,
    activeStyle.modelFirstName,
    activeMaterial.label,
    activeColor.label,
    activeBodySize.label,
    activeBodySize.subtitle,
    viewSide,
    displayPrice,
    styleId,
    outfitId,
    flashNotice,
  ]);

  return (
    <main
      className="relative w-full h-full overflow-hidden select-none"
      style={{ backgroundColor: activeLook.bgHex }}
      data-style={styleId}
      data-outfit={outfitId}
      data-view={viewSide}
      data-hotspots={showHotspots ? 'on' : 'off'}
      data-fabric={fabricMaterialId}
      data-color={fabricColorId}
      data-cut={underwearCutId}
      data-size={bodySizeId}
      data-look={studioLookId}
      data-motion={motionMode}
    >
      {/* Dedicated isolated WebGL 3D Studio Stage (also accepts direct .glb/.gltf drag-and-drop) */}
      <div
        ref={canvasMountRef}
        data-testid="atelier-3d-viewport"
        onDragOver={(e) => {
          e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files?.[0];
          if (file && /\.(glb|gltf)$/i.test(file.name)) {
            void handleImportGltfFile(file);
          }
        }}
        className={`absolute inset-0 w-full h-full ${
          interactionMode === 'turn' ? 'cursor-ew-resize' : 'cursor-grab active:cursor-grabbing'
        }`}
        aria-label="Interactive underwear and beachwear showcase"
      />

      {/* Interactive Touch Hotspot Markers guiding soft-tissue reaction zones */}
      <HotspotOverlay
        visible={showHotspots}
        viewSide={viewSide}
        onHotspotTap={handleHotspotTap}
        onHotspotDragStart={handleHotspotDragStart}
        registerPositionUpdater={registerHotspotUpdater}
      />

      {/* Top 3-zone Editorial Header */}
      <TopBar
        brandName={campaign.brandName}
        activeStyleId={styleId}
        isLightUi={false}
        onSelectStyle={handleSelectStyle}
        onOpenCampaignModal={() => setCampaignOpen(true)}
      />

      {/* Minimal Editorial Product Spec Overlay (Top-Left, Unobstructed Center) */}
      <div className="fixed top-16 sm:top-20 left-4 sm:left-8 z-10 pointer-events-none max-w-[calc(100vw-164px)] sm:max-w-[380px]">
        <h1
          className="font-serif text-[15px] leading-snug sm:text-3xl sm:leading-tight font-medium tracking-tight text-[#F5F1EC]"
          style={{ textWrap: 'balance' }}
        >
          {activeHeadline}
        </h1>
        <p className="mt-1 sm:mt-1.5 text-xs sm:text-sm font-normal text-[#B8B1AD]">
          <span className="font-mono font-medium tabular-nums">{displayPrice}</span>
          <span aria-hidden="true"> · </span>
          <span>
            {activeStyle.modelFirstName} · {activeMaterial.label}
            {fabricColorId !== 'original' ? ` · ${activeColor.label}` : ''}
          </span>
          <span className="hidden sm:inline" aria-hidden="true">
            {' '}
            ·{' '}
          </span>
          <span className="hidden sm:inline">
            {activeBodySize.label} · {activeBodySize.subtitle}
          </span>
        </p>
        <p className="hidden sm:block mt-1 text-xs leading-relaxed text-[#9C9692] tabular-nums">
          {activeBodySize.usRange} · {activeFit.measurementsLabel} ·{' '}
          {outfitId === 'signature' ? activeCut.coverage : activeOutfit.coverage}
        </p>
      </div>

      {/* Top-Right Front / Back Toggle + Quick Zoom Controls */}
      <div className="fixed top-16 sm:top-20 right-4 sm:right-8 z-20 flex flex-col items-end gap-2">
        <div className="flex items-center gap-1.5">
          <div
            className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#171A1C]/90 border border-white/12"
            role="group"
            aria-label="Model angle view"
          >
            <button
              type="button"
              onClick={() => setViewSide('front')}
              aria-pressed={viewSide === 'front'}
              className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                viewSide === 'front'
                  ? 'bg-[#EFE8DF] text-[#141618]'
                  : 'text-[#C8C2BE] hover:text-white'
              }`}
            >
              Front
            </button>
            <button
              type="button"
              onClick={() => setViewSide('back')}
              aria-pressed={viewSide === 'back'}
              className={`px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                viewSide === 'back'
                  ? 'bg-[#EFE8DF] text-[#141618]'
                  : 'text-[#C8C2BE] hover:text-white'
              }`}
            >
              Back
            </button>
          </div>
        </div>

        {/* Direct Zoom In / Reset / Zoom Out control */}
        <div
          className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#171A1C]/90 border border-white/12"
          role="group"
          aria-label="Zoom controls"
        >
          <button
            type="button"
            onClick={() => stageRef.current?.zoomBy(1.24)}
            aria-label="Zoom out"
            className="p-1.5 rounded-md text-[#C8C2BE] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => stageRef.current?.resetZoom()}
            aria-label="Reset zoom"
            title="Reset zoom (1.0x)"
            className="px-2 py-1 rounded-md text-[11px] font-mono tabular-nums text-[#E5DFDA] hover:bg-white/10 transition-colors cursor-pointer"
          >
            {liveZoom.toFixed(1)}×
          </button>
          <button
            type="button"
            onClick={() => stageRef.current?.zoomBy(0.8)}
            aria-label="Zoom in"
            className="p-1.5 rounded-md text-[#C8C2BE] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <p className="hidden sm:block text-xs text-[#A6A09C] pointer-events-none text-right">
          {interactionMode === 'turn'
            ? 'Drag anywhere to orbit 360° · Scroll to zoom'
            : `Touch or drag 3D body on ${viewSide === 'back' ? 'backside' : 'bust'} · Drag backdrop to orbit 360°`}
        </p>
        {statusNotice && (
          <p
            role="status"
            aria-live="polite"
            className="hidden sm:block text-xs font-medium text-[#F5F1EC] pointer-events-none text-right"
          >
            {statusNotice}
          </p>
        )}
      </div>

      {/* Unified Floating Bottom Dock */}
      <BottomDock
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((prev) => !prev)}
        activeStyle={activeStyle}
        activeOutfit={activeOutfit}
        viewSide={viewSide}
        interactionMode={interactionMode}
        showHotspots={showHotspots}
        fabricMaterialId={fabricMaterialId}
        fabricColorId={fabricColorId}
        bodySizeId={bodySizeId}
        sizeValue={sizeValue}
        bustFine={bustFine}
        hipFine={hipFine}
        activeFit={activeFit}
        studioLookId={studioLookId}
        motionMode={motionMode}
        cameraAngle={cameraAngle}
        campaign={campaign}
        soundEnabled={soundEnabled}
        isFullscreen={isFullscreen}
        liveStability={liveStability}
        testCount={testCount}
        savedCount={savedCount}
        shakeStatus={shakeStatus}
        onSelectStyle={handleSelectStyle}
        onSelectOutfit={handleSelectOutfit}
        onToggleViewSide={handleToggleViewSide}
        onToggleHotspots={() => setShowHotspots((prev) => !prev)}
        onSelectInteractionMode={setInteractionMode}
        onSelectFabricMaterial={handleSelectFabricMaterial}
        onSelectFabricColor={handleSelectFabricColor}
        onSelectBodySize={handleSelectBodySize}
        onChangeSizeValue={handleChangeSizeValue}
        onChangeBustFine={setBustFine}
        onChangeHipFine={setHipFine}
        onResetCustomFit={handleResetCustomFit}
        onUpdateCampaign={handleUpdateCampaign}
        onSelectStudioLook={setStudioLookId}
        onSelectMotionMode={setMotionMode}
        onTriggerBounceTest={handleTriggerBounce}
        onTriggerPhoneShake={handleTriggerPhoneShake}
        onEnablePhoneShake={handleEnablePhoneShake}
        onSelectCameraAngle={handleSelectCameraAngle}
        onZoomIn={() => stageRef.current?.zoomBy(0.8)}
        onZoomOut={() => stageRef.current?.zoomBy(1.24)}
        onToggleSound={() => setSoundEnabled((s) => !s)}
        onToggleFullscreen={handleToggleFullscreen}
        onSaveLook={handleSaveLook}
        onExportPoster={handleExportPoster}
        customGltfName={customGltfName}
        onImportGltfFile={handleImportGltfFile}
        onResetReferenceModel={handleResetReferenceModel}
        onDownloadBlenderKit={handleDownloadBlenderKit}
      />

      {/* Brand Campaign Customization Modal */}
      <CampaignModal
        open={campaignOpen}
        isLightUi={false}
        campaign={campaign}
        defaultPrice={outfitId === 'signature' ? activeStyle.price : activeOutfit.price}
        onChange={handleUpdateCampaign}
        onExportPoster={handleExportPoster}
        onClose={() => setCampaignOpen(false)}
      />
    </main>
  );
}
