import { GARMENT_STYLES, type GarmentStyleId } from '../data/catalog';

interface TopBarProps {
  brandName: string;
  activeStyleId: GarmentStyleId;
  isLightUi: boolean;
  onSelectStyle: (id: GarmentStyleId) => void;
  onOpenCampaignModal: () => void;
}

export function TopBar({
  brandName,
  activeStyleId,
  isLightUi,
  onSelectStyle,
  onOpenCampaignModal,
}: TopBarProps) {
  const borderClass = isLightUi ? 'border-stone-900/10' : 'border-white/10';
  const bgClass = isLightUi ? 'bg-[#EAE5DF]/92' : 'bg-[#14171A]/92';
  const brandText = isLightUi ? 'text-stone-900' : 'text-[#F5F1EC]';
  const navInactive = isLightUi
    ? 'text-stone-600 hover:text-stone-900'
    : 'text-[#A8A3A0] hover:text-white';
  const navActive = isLightUi
    ? 'text-stone-950 border-b border-stone-900'
    : 'text-white border-b border-[#E5D4BE]';
  const ctaClass = isLightUi
    ? 'bg-stone-900 text-stone-50 hover:bg-stone-800'
    : 'bg-[#EFE8DF] text-[#141618] hover:bg-white';

  const intimatesModels = GARMENT_STYLES.filter((s) => s.category === 'intimates');
  const resortModels = GARMENT_STYLES.filter((s) => s.category === 'beachwear');

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-20 flex items-center justify-between gap-4 sm:gap-6 px-4 sm:px-8 h-14 sm:h-16 border-b transition-colors duration-200 ${bgClass} ${borderClass}`}
    >
      {/* Zone 1: Single-line brand wordmark */}
      <a
        href="#stage"
        onClick={(e) => e.preventDefault()}
        className={`font-serif text-xl sm:text-2xl font-medium tracking-[0.06em] whitespace-nowrap shrink-0 truncate max-w-[160px] sm:max-w-[210px] ${brandText}`}
      >
        {brandName.trim() || 'ATELIER FORM'}
      </a>

      {/* Zone 2: Studio model cast switcher (switching models keeps the selected underwear outfit) */}
      <nav
        aria-label="Studio models"
        className="hidden md:flex items-center gap-4 lg:gap-6 overflow-x-auto"
      >
        {intimatesModels.map((model) => {
          const active = model.id === activeStyleId;
          return (
            <button
              key={model.id}
              type="button"
              onClick={() => onSelectStyle(model.id)}
              aria-current={active ? 'page' : undefined}
              className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 ${
                active ? navActive : navInactive
              }`}
            >
              {model.modelFirstName}
            </button>
          );
        })}

        <span className="h-3.5 w-px bg-white/15 shrink-0" aria-hidden="true" />

        {resortModels.map((model) => {
          const active = model.id === activeStyleId;
          return (
            <button
              key={model.id}
              type="button"
              onClick={() => onSelectStyle(model.id)}
              aria-current={active ? 'page' : undefined}
              className={`py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 ${
                active ? navActive : navInactive
              }`}
            >
              {model.modelFirstName}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary campaign action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenCampaignModal}
          className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${ctaClass}`}
        >
          Customize Ad
        </button>
      </div>
    </header>
  );
}
