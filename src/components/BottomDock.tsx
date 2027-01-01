import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Hand,
  Maximize2,
  Minimize2,
  Palette,
  RefreshCw,
  Rotate3d,
  Shirt,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tag,
  Upload,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ShakePermissionStatus } from '../engine/shakeSensor';
import type { StageInteractionMode } from '../scene/StudioModelStage';
import {
  BODY_SIZES,
  CAMERA_PRESETS,
  FABRIC_COLORS,
  FABRIC_MATERIALS,
  GARMENT_STYLES,
  STUDIO_LOOKS,
  UNDERWEAR_OUTFITS,
  type BodySizeId,
  type BrandBandStyleId,
  type CameraAngleId,
  type CampaignConfig,
  type FabricColorId,
  type FabricMaterialId,
  type GarmentStyle,
  type GarmentStyleId,
  type InteractiveFitResult,
  type MotionModeId,
  type OutfitId,
  type StudioLookId,
  type UnderwearOutfitSpec,
  type ViewSide,
} from '../data/catalog';

export type DockTabId = 'wardrobe' | 'fabric' | 'size' | 'brand' | 'studio';

interface BottomDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeStyle: GarmentStyle;
  activeOutfit: UnderwearOutfitSpec;
  viewSide: ViewSide;
  interactionMode: StageInteractionMode;
  showHotspots: boolean;
  fabricMaterialId: FabricMaterialId;
  fabricColorId: FabricColorId;
  bodySizeId: BodySizeId;
  sizeValue: number;
  bustFine: number;
  hipFine: number;
  activeFit: InteractiveFitResult;
  studioLookId: StudioLookId;
  motionMode: MotionModeId;
  cameraAngle: CameraAngleId;
  campaign: CampaignConfig;
  soundEnabled: boolean;
  isFullscreen: boolean;
  liveStability: number;
  testCount: number;
  savedCount: number;
  shakeStatus: ShakePermissionStatus;
  onSelectStyle: (id: GarmentStyleId) => void;
  onSelectOutfit: (id: OutfitId) => void;
  onToggleViewSide: () => void;
  onToggleHotspots: () => void;
  onSelectInteractionMode: (mode: StageInteractionMode) => void;
  onSelectFabricMaterial: (mat: FabricMaterialId) => void;
  onSelectFabricColor: (col: FabricColorId) => void;
  onSelectBodySize: (size: BodySizeId) => void;
  onChangeSizeValue: (val: number) => void;
  onChangeBustFine: (val: number) => void;
  onChangeHipFine: (val: number) => void;
  onResetCustomFit: () => void;
  onUpdateCampaign: (next: CampaignConfig) => void;
  onSelectStudioLook: (id: StudioLookId) => void;
  onSelectMotionMode: (mode: MotionModeId) => void;
  onTriggerBounceTest: () => void;
  onTriggerPhoneShake: () => void;
  onEnablePhoneShake: () => void;
  onSelectCameraAngle: (angle: CameraAngleId) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onToggleSound: () => void;
  onToggleFullscreen: () => void;
  onSaveLook: () => void;
  onExportPoster: () => void;
  customGltfName?: string | null;
  onImportGltfFile?: (file: File) => void;
  onResetReferenceModel?: () => void;
  onDownloadBlenderKit?: () => void;
}

const TABS: { id: DockTabId; label: string; shortLabel: string; icon: typeof Shirt }[] = [
  { id: 'wardrobe', label: 'Wardrobe', shortLabel: 'Wardrobe', icon: Sparkles },
  { id: 'fabric', label: 'Fabric & Color', shortLabel: 'Fabric', icon: Palette },
  { id: 'size', label: 'Sizes & Body', shortLabel: 'Sizes', icon: Shirt },
  { id: 'brand', label: 'Brand Band', shortLabel: 'Brand', icon: Tag },
  { id: 'studio', label: 'Physics & Studio', shortLabel: 'Studio', icon: SlidersHorizontal },
];

const BAND_STYLES: { id: BrandBandStyleId; label: string }[] = [
  { id: 'jacquard', label: 'Jacquard Repeat' },
  { id: 'centered', label: 'Center Crest' },
  { id: 'bold', label: 'Bold Logo' },
];

export function BottomDock({
  collapsed,
  onToggleCollapse,
  activeStyle,
  activeOutfit,
  viewSide,
  interactionMode,
  showHotspots,
  fabricMaterialId,
  fabricColorId,
  bodySizeId,
  sizeValue,
  bustFine,
  hipFine,
  activeFit,
  studioLookId,
  motionMode,
  cameraAngle,
  campaign,
  soundEnabled,
  isFullscreen,
  liveStability,
  testCount,
  savedCount,
  shakeStatus,
  onSelectStyle,
  onSelectOutfit,
  onToggleViewSide,
  onToggleHotspots,
  onSelectInteractionMode,
  onSelectFabricMaterial,
  onSelectFabricColor,
  onSelectBodySize,
  onChangeSizeValue,
  onChangeBustFine,
  onChangeHipFine,
  onResetCustomFit,
  onUpdateCampaign,
  onSelectStudioLook,
  onSelectMotionMode,
  onTriggerBounceTest,
  onTriggerPhoneShake,
  onEnablePhoneShake,
  onSelectCameraAngle,
  onZoomIn,
  onZoomOut,
  onToggleSound,
  onToggleFullscreen,
  onSaveLook,
  onExportPoster,
  customGltfName = null,
  onImportGltfFile,
  onResetReferenceModel,
  onDownloadBlenderKit,
}: BottomDockProps) {
  const [activeTab, setActiveTab] = useState<DockTabId>('wardrobe');

  const panelBg = 'bg-[#171A1C]/95 border-white/12 text-[#F3EFEA]';
  const subText = 'text-[#A6A2A0]';
  const divider = 'border-white/10';
  const segTrack = 'bg-white/6';
  const segActive = 'bg-[#EFE8DF] text-[#141618]';
  const segIdle = 'text-[#D0CBC7] hover:bg-white/10';
  const handleBg = 'bg-[#171A1C]/95 border-white/12 text-[#D0CBC7] hover:text-white';

  const activeBodySize = activeFit.nearestSize;
  const activeMaterial =
    FABRIC_MATERIALS.find((m) => m.id === fabricMaterialId) ?? FABRIC_MATERIALS[0];
  const activeSwatch = FABRIC_COLORS.find((c) => c.id === fabricColorId) ?? FABRIC_COLORS[0];
  const hasCustomFine = Math.abs(bustFine) > 0.02 || Math.abs(hipFine) > 0.02;

  return (
    <div
      className="fixed left-1/2 bottom-3 sm:bottom-5 z-20 -translate-x-1/2 w-[min(1020px,96vw)] pointer-events-none"
      data-testid="bottom-dock-wrapper"
    >
      {/* Top dock action strip: Flip Front/Back + Touch/Turn Mode + Hotspots + Collapse */}
      <div className="flex items-center justify-center gap-1.5 sm:gap-2 mb-1.5 flex-wrap">
        <button
          type="button"
          onClick={onToggleViewSide}
          className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${handleBg}`}
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{viewSide === 'front' ? 'Turn to Back' : 'Turn to Front'}</span>
        </button>

        <div
          className="pointer-events-auto inline-flex items-center p-0.5 rounded-md border border-white/12 bg-[#171A1C]/95"
          role="group"
          aria-label="Pointer gesture mode"
        >
          <button
            type="button"
            onClick={() => onSelectInteractionMode('touch')}
            aria-pressed={interactionMode === 'touch'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              interactionMode === 'touch' ? segActive : segIdle
            }`}
          >
            <Hand className="w-3 h-3" aria-hidden="true" />
            <span>Touch</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectInteractionMode('turn')}
            aria-pressed={interactionMode === 'turn'}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              interactionMode === 'turn' ? segActive : segIdle
            }`}
          >
            <Rotate3d className="w-3 h-3" aria-hidden="true" />
            <span>360° Orbit</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleHotspots}
          aria-pressed={showHotspots}
          data-testid="toggle-hotspots-btn"
          className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            showHotspots
              ? 'bg-[#EFE8DF] border-[#EFE8DF] text-[#141618]'
              : handleBg
          }`}
        >
          <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Hotspots</span>
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${handleBg}`}
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{collapsed ? 'Show Controls' : 'Hide Controls'}</span>
          <span className="sm:hidden">{collapsed ? 'Controls' : 'Hide'}</span>
        </button>
      </div>

      {/* Main Unified Horizontal Control Dock */}
      {!collapsed && (
        <section
          aria-label="Showcase studio controls"
          className={`pointer-events-auto rounded-xl border shadow-2xl overflow-hidden transition-colors duration-200 ${panelBg}`}
        >
          {/* Tab bar */}
          <div className={`flex items-center justify-between gap-2 px-2 sm:px-4 py-2 border-b ${divider}`}>
            <div
              className="grid grid-cols-5 sm:flex items-center gap-1 w-full sm:w-auto"
              role="tablist"
              aria-label="Control categories"
            >
              {TABS.map(({ id, label, shortLabel, icon: Icon }) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-label={label}
                    onClick={() => setActiveTab(id)}
                    className={`inline-flex items-center justify-center gap-1.5 px-1.5 sm:px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      selected ? segActive : segIdle
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0 hidden xs:inline sm:inline" aria-hidden="true" />
                    <span className="sm:hidden">{shortLabel}</span>
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            <div className="hidden lg:flex items-center gap-2 shrink-0">
              <span className={`text-xs tabular-nums ${subText}`}>
                {activeStyle.modelFirstName} · {activeOutfit.shortLabel} · {activeMaterial.label} · {activeBodySize.label} · {liveStability}% Support
              </span>
            </div>
          </div>

          {/* Active Tab Content */}
          <div className="px-3 sm:px-5 py-3 sm:py-3.5">
            {activeTab === 'wardrobe' && (
              <div className="flex flex-col gap-3">
                {/* Row 1: All 9 Realistic Bras, Panties & Beachwear Sets (dress the active model) */}
                <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                  <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                    Bras &amp; Panties
                  </span>
                  <div
                    className={`inline-flex items-center gap-1 p-0.5 rounded-lg shrink-0 ${segTrack}`}
                    role="group"
                    aria-label="Underwear and beachwear wardrobe"
                  >
                    {UNDERWEAR_OUTFITS.map((outfit) => {
                      const active = outfit.id === activeOutfit.id;
                      return (
                        <button
                          key={outfit.id}
                          type="button"
                          onClick={() => onSelectOutfit(outfit.id)}
                          aria-pressed={active}
                          title={`${outfit.name} — ${outfit.description}`}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            active ? segActive : segIdle
                          }`}
                        >
                          {outfit.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Row 2: Studio Model Cast Switcher (keeps chosen bra/panty!) + Shake & Save */}
                <div className={`flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t ${divider}`}>
                  <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Models
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Studio models">
                      {GARMENT_STYLES.map((st) => {
                        const active = st.id === activeStyle.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => onSelectStyle(st.id)}
                            aria-pressed={active}
                            className={`inline-flex items-center gap-1.5 pr-2.5 pl-1 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              active ? segActive : `${segTrack} ${segIdle}`
                            }`}
                          >
                            <img
                              src={viewSide === 'back' ? st.backImageUrl : st.frontImageUrl}
                              alt={st.modelFirstName}
                              referrerPolicy="no-referrer"
                              className="w-5 h-5 rounded object-cover object-top shrink-0"
                            />
                            <span>{st.modelFirstName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onTriggerPhoneShake}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-white/20 hover:bg-white/10 text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Shake</span>
                    </button>

                    <button
                      type="button"
                      onClick={onSaveLook}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${segActive}`}
                    >
                      {savedCount > 0 ? `Saved (${savedCount})` : 'Save Look'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'fabric' && (
              <div className="flex flex-col gap-3">
                {/* Row 1: Fabric Texture Material Picker (Cotton / Satin / Silk / Lace) + Color Swatch Picker */}
                <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
                  <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Material
                    </span>
                    <div
                      className={`inline-flex items-center gap-1 p-0.5 rounded-lg shrink-0 ${segTrack}`}
                      role="group"
                      aria-label="Fabric texture selection"
                    >
                      {FABRIC_MATERIALS.map((mat) => {
                        const active = mat.id === fabricMaterialId;
                        return (
                          <button
                            key={mat.id}
                            type="button"
                            onClick={() => onSelectFabricMaterial(mat.id)}
                            aria-pressed={active}
                            title={`${mat.label} — ${mat.subtitle}`}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              active ? segActive : segIdle
                            }`}
                          >
                            {mat.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Color
                    </span>
                    <div
                      className="flex items-center gap-1.5 shrink-0 py-0.5"
                      role="group"
                      aria-label="Fabric color swatches"
                    >
                      {FABRIC_COLORS.map((swatch) => {
                        const active = swatch.id === fabricColorId;
                        const isOriginal = swatch.id === 'original';
                        return (
                          <button
                            key={swatch.id}
                            type="button"
                            onClick={() => onSelectFabricColor(swatch.id)}
                            aria-pressed={active}
                            aria-label={swatch.label}
                            title={swatch.label}
                            className={`relative w-6 h-6 rounded-md shrink-0 transition-transform cursor-pointer border ${
                              active
                                ? 'border-white scale-110 ring-2 ring-[#EFE8DF]/70 ring-offset-1 ring-offset-[#171A1C]'
                                : 'border-white/25 hover:scale-105'
                            }`}
                            style={
                              isOriginal
                                ? {
                                    background:
                                      'linear-gradient(135deg, #4B2B22 0%, #C67B83 50%, #1B5578 100%)',
                                  }
                                : { backgroundColor: swatch.hex }
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Row 2: Quick Wardrobe Switcher + Shake & Save */}
                <div className={`flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t ${divider}`}>
                  <div className="flex items-center gap-2 min-w-0 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Outfit
                    </span>
                    <div className={`inline-flex items-center gap-1 p-0.5 rounded-lg shrink-0 ${segTrack}`}>
                      {UNDERWEAR_OUTFITS.map((outfit) => {
                        const active = outfit.id === activeOutfit.id;
                        return (
                          <button
                            key={outfit.id}
                            type="button"
                            onClick={() => onSelectOutfit(outfit.id)}
                            aria-pressed={active}
                            className={`px-2 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              active ? segActive : segIdle
                            }`}
                          >
                            {outfit.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onTriggerPhoneShake}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-white/20 hover:bg-white/10 text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Shake</span>
                    </button>

                    <button
                      type="button"
                      onClick={onSaveLook}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${segActive}`}
                    >
                      {savedCount > 0 ? `Saved (${savedCount})` : 'Save Look'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'size' && (
              <div className="flex flex-col gap-3">
                {/* Row 1: 5 Curated Interactive Model Sizes (S Slim -> 2XL Plus) + Live Continuous Size Morph Slider */}
                <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Size
                    </span>
                    <div
                      className={`grid grid-cols-5 sm:inline-flex items-center gap-1 p-0.5 rounded-lg flex-1 sm:flex-initial ${segTrack}`}
                      role="group"
                      aria-label="Interactive model sizes"
                    >
                      {BODY_SIZES.map((sz) => {
                        const active = sz.id === bodySizeId;
                        return (
                          <button
                            key={sz.id}
                            type="button"
                            onClick={() => onSelectBodySize(sz.id)}
                            aria-pressed={active}
                            title={`${sz.label} (${sz.usRange}) — ${sz.subtitle} · ${sz.measurements}`}
                            className={`flex flex-col sm:flex-row items-center justify-center sm:gap-1.5 px-1 sm:px-2.5 py-1 sm:py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                              active ? segActive : segIdle
                            }`}
                          >
                            <span className="font-mono font-semibold leading-tight">{sz.label}</span>
                            <span className="opacity-75 text-[10px] sm:text-[11px] leading-tight">
                              {sz.subtitle === 'Voluptuous' ? (
                                <>
                                  <span className="sm:hidden">Full</span>
                                  <span className="hidden sm:inline">{sz.subtitle}</span>
                                </>
                              ) : (
                                sz.subtitle
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Interactive Continuous Size Morph Slider + Live Anatomical Readout */}
                  <div className="flex items-center gap-2.5 flex-1 min-w-[200px] max-w-[360px]">
                    <label
                      htmlFor="size-morph-slider"
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}
                    >
                      Morph
                    </label>
                    <input
                      id="size-morph-slider"
                      type="range"
                      min={0}
                      max={4}
                      step={0.05}
                      value={sizeValue}
                      onChange={(e) => onChangeSizeValue(parseFloat(e.target.value))}
                      aria-label="Interactive body size morph slider"
                      className="w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#EFE8DF] cursor-pointer"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-[#E5DFDA] whitespace-nowrap shrink-0">
                      {activeFit.measurementsLabel}
                    </span>
                  </div>
                </div>

                {/* Row 2: Live Bust & Hip/Back Proportion Fine-Tune Sliders + Reset + Shake & Save */}
                <div className={`flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5 pt-2.5 border-t ${divider}`}>
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 flex-1 min-w-[240px]">
                    <div className="flex items-center gap-2 flex-1 min-w-[130px]">
                      <label
                        htmlFor="bust-fine-slider"
                        className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}
                      >
                        Bust
                      </label>
                      <input
                        id="bust-fine-slider"
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={bustFine}
                        onChange={(e) => onChangeBustFine(parseFloat(e.target.value))}
                        aria-label="Interactive bust fullness slider"
                        className="w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#EFE8DF] cursor-pointer"
                      />
                      <span className="text-[11px] font-mono tabular-nums text-[#D0CBC7] w-9 text-right shrink-0">
                        {activeFit.bustInches}&quot;
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-1 min-w-[130px]">
                      <label
                        htmlFor="hip-fine-slider"
                        className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}
                      >
                        Hip &amp; Back
                      </label>
                      <input
                        id="hip-fine-slider"
                        type="range"
                        min={-1}
                        max={1}
                        step={0.05}
                        value={hipFine}
                        onChange={(e) => onChangeHipFine(parseFloat(e.target.value))}
                        aria-label="Interactive hip and backside fullness slider"
                        className="w-full h-1.5 rounded-lg appearance-none bg-white/15 accent-[#EFE8DF] cursor-pointer"
                      />
                      <span className="text-[11px] font-mono tabular-nums text-[#D0CBC7] w-9 text-right shrink-0">
                        {activeFit.hipInches}&quot;
                      </span>
                    </div>

                    {hasCustomFine && (
                      <button
                        type="button"
                        onClick={onResetCustomFit}
                        className="px-2 py-1 rounded-md text-[11px] font-medium border border-white/15 text-[#D0CBC7] hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        Reset Fit
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onTriggerPhoneShake}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-white/20 hover:bg-white/10 text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Shake</span>
                    </button>

                    <button
                      type="button"
                      onClick={onSaveLook}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${segActive}`}
                    >
                      {savedCount > 0 ? `Saved (${savedCount})` : 'Save Look'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'brand' && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Live Underwear Brand Name Input */}
                  <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                    <label
                      htmlFor="dock-brand-input"
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}
                    >
                      Brand Text
                    </label>
                    <input
                      id="dock-brand-input"
                      type="text"
                      maxLength={22}
                      value={campaign.brandName}
                      onChange={(e) =>
                        onUpdateCampaign({
                          ...campaign,
                          brandName: e.target.value,
                          showWaistbandLogo: true,
                        })
                      }
                      placeholder="Type brand name..."
                      className="w-full max-w-[220px] px-3 py-1.5 rounded-md bg-white/8 border border-white/15 text-xs text-white placeholder:text-white/40 outline-none focus:border-[#EFE8DF]"
                    />
                  </div>

                  {/* Band Typography Style */}
                  <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Weave
                    </span>
                    <div className={`inline-flex items-center gap-1 p-0.5 rounded-lg shrink-0 ${segTrack}`}>
                      {BAND_STYLES.map((bs) => (
                        <button
                          key={bs.id}
                          type="button"
                          onClick={() =>
                            onUpdateCampaign({
                              ...campaign,
                              bandStyle: bs.id,
                              showWaistbandLogo: true,
                            })
                          }
                          aria-pressed={campaign.showWaistbandLogo && campaign.bandStyle === bs.id}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            campaign.showWaistbandLogo && campaign.bandStyle === bs.id
                              ? segActive
                              : segIdle
                          }`}
                        >
                          {bs.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign({
                          ...campaign,
                          showWaistbandLogo: !campaign.showWaistbandLogo,
                        })
                      }
                      aria-pressed={campaign.showWaistbandLogo}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        campaign.showWaistbandLogo
                          ? 'border-[#EFE8DF]/40 text-[#EFE8DF] hover:bg-white/10'
                          : 'border-white/15 text-[#A6A2A0] hover:bg-white/10'
                      }`}
                    >
                      {campaign.showWaistbandLogo ? 'Band On' : 'Band Off'}
                    </button>
                  </div>
                </div>

                {/* Model Cast Switcher + Active Outfit Spec */}
                <div className={`flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t ${divider}`}>
                  <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Models
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {GARMENT_STYLES.map((st) => {
                        const active = st.id === activeStyle.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => onSelectStyle(st.id)}
                            aria-pressed={active}
                            className={`inline-flex items-center gap-1.5 pr-2.5 pl-1 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              active ? segActive : `${segTrack} ${segIdle}`
                            }`}
                          >
                            <img
                              src={viewSide === 'back' ? st.backImageUrl : st.frontImageUrl}
                              alt={st.modelFirstName}
                              referrerPolicy="no-referrer"
                              className="w-5 h-5 rounded object-cover object-top shrink-0"
                            />
                            <span>{st.modelFirstName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <span className={`hidden sm:inline text-xs ${subText}`}>
                    {activeOutfit.id === 'signature' ? activeStyle.braType : activeOutfit.braType} · {activeSwatch.label}
                  </span>
                </div>
              </div>
            )}

            {activeTab === 'studio' && (
              <div className="flex flex-col gap-3">
                {/* Row 1: Realistic Physics Motion Modes + Phone Shake + Live Stability */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-medium whitespace-nowrap ${subText}`}>Motion</span>
                    <div className={`inline-flex items-center gap-1 p-0.5 rounded-lg ${segTrack}`}>
                      {(
                        [
                          { id: 'still', label: 'Studio Still' },
                          { id: 'walk', label: 'Runway Walk' },
                          { id: 'stride', label: 'Active Stride' },
                        ] as { id: MotionModeId; label: string }[]
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onSelectMotionMode(m.id)}
                          aria-pressed={motionMode === m.id}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            motionMode === m.id ? segActive : segIdle
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={onTriggerPhoneShake}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-white/20 hover:bg-white/10 text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Shake Test</span>
                    </button>

                    <button
                      type="button"
                      onClick={onEnablePhoneShake}
                      aria-pressed={shakeStatus === 'granted'}
                      className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        shakeStatus === 'granted' ? segActive : `${segTrack} ${segIdle}`
                      }`}
                    >
                      {shakeStatus === 'granted'
                        ? 'Phone Shake Ready'
                        : shakeStatus === 'denied'
                          ? 'Motion Blocked'
                          : 'Phone Shake'}
                    </button>

                    <button
                      type="button"
                      onClick={onTriggerBounceTest}
                      className="hidden md:inline-flex px-2.5 py-1.5 rounded-md text-xs font-medium border border-white/15 hover:bg-white/10 text-[#D0CBC7] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      Impulse
                    </button>

                    {onImportGltfFile && (
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-white/15 hover:bg-white/10 text-[#D0CBC7] whitespace-nowrap shrink-0 transition-colors cursor-pointer">
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{customGltfName ? 'Replace .GLB' : 'Load .GLB'}</span>
                        <input
                          type="file"
                          accept=".glb,.gltf"
                          className="sr-only"
                          aria-label="Load custom 3D GLB or GLTF model"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) onImportGltfFile(f);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                    )}

                    {customGltfName && onResetReferenceModel && (
                      <button
                        type="button"
                        onClick={onResetReferenceModel}
                        className="px-2 py-1.5 rounded-md text-xs font-medium border border-white/15 hover:bg-white/10 text-[#EFE8DF] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        Reset 3D
                      </button>
                    )}

                    {onDownloadBlenderKit && (
                      <button
                        type="button"
                        onClick={onDownloadBlenderKit}
                        title="Download Blender 4.x MPFB2 Photorealistic Digital Human Export Script"
                        className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-white/15 hover:bg-white/10 text-[#D0CBC7] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>MPFB2 Kit</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs tabular-nums">
                    <span className={subText}>Support</span>
                    <span className="font-mono font-medium">{liveStability}%</span>
                    <span className={subText}>·</span>
                    <span className={subText}>Tests</span>
                    <span className="font-mono font-medium">{testCount}</span>
                  </div>
                </div>

                {/* Row 2: Studio Lighting, Framing, Sound, Zoom, Export */}
                <div className={`flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t ${divider}`}>
                  <div className="flex items-center gap-2 max-w-full overflow-x-auto">
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${subText}`}>
                      Lighting
                    </span>
                    <div className={`inline-flex items-center gap-1 p-0.5 rounded-lg shrink-0 ${segTrack}`}>
                      {STUDIO_LOOKS.map((look) => (
                        <button
                          key={look.id}
                          type="button"
                          onClick={() => onSelectStudioLook(look.id)}
                          aria-pressed={studioLookId === look.id}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            studioLookId === look.id ? segActive : segIdle
                          }`}
                        >
                          {look.name}
                        </button>
                      ))}
                    </div>

                    <div className={`hidden xl:inline-flex items-center gap-1 p-0.5 rounded-lg shrink-0 ${segTrack}`}>
                      {CAMERA_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onSelectCameraAngle(preset.id)}
                          aria-pressed={cameraAngle === preset.id}
                          className={`px-2 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            cameraAngle === preset.id ? segActive : segIdle
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleSound}
                      aria-pressed={soundEnabled}
                      aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
                      className="p-2 rounded-md border border-white/15 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {soundEnabled ? (
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onZoomOut}
                      aria-label="Zoom out"
                      className="p-2 rounded-md border border-white/15 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onZoomIn}
                      aria-label="Zoom in"
                      className="p-2 rounded-md border border-white/15 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onToggleFullscreen}
                      aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                      className="p-2 rounded-md border border-white/15 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onExportPoster}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${segActive}`}
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Export Ad</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
