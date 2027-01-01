import { Download, X } from 'lucide-react';
import type { CampaignConfig } from '../data/catalog';

interface CampaignModalProps {
  open: boolean;
  isLightUi: boolean;
  campaign: CampaignConfig;
  defaultPrice: number;
  onChange: (next: CampaignConfig) => void;
  onExportPoster: () => void;
  onClose: () => void;
}

export function CampaignModal({
  open,
  isLightUi,
  campaign,
  defaultPrice,
  onChange,
  onExportPoster,
  onClose,
}: CampaignModalProps) {
  if (!open) return null;

  const surface = isLightUi
    ? 'bg-[#F8F5F0] text-stone-900 border-stone-900/15'
    : 'bg-[#1D1725] text-[#F4EFEA] border-white/15';
  const inputStyle = isLightUi
    ? 'bg-white border-stone-900/15 text-stone-900 placeholder:text-stone-400 focus:border-stone-900'
    : 'bg-[#130F19] border-white/15 text-white placeholder:text-[#7D728A] focus:border-[#E5D4BE]';
  const muted = isLightUi ? 'text-stone-600' : 'text-[#A99EB6]';
  const primaryBtn = isLightUi
    ? 'bg-stone-900 text-white hover:bg-stone-800'
    : 'bg-[#EFE8DF] text-[#17121D] hover:bg-white';
  const secondaryBtn = isLightUi
    ? 'border-stone-900/20 text-stone-800 hover:bg-stone-900/6'
    : 'border-white/20 text-[#EFE8DF] hover:bg-white/10';

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="campaign-modal-title"
    >
      <div className={`w-full max-w-md rounded-xl border p-6 shadow-2xl ${surface}`}>
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 id="campaign-modal-title" className="font-serif text-2xl font-medium tracking-tight">
              Campaign &amp; Brand Studio
            </h2>
            <p className={`text-xs mt-1 ${muted}`}>
              Personalize your brand wordmark, pricing, and campaign overlay for live client presentations and exported ads.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close campaign studio"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${muted} hover:opacity-100`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onClose();
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="brand-name-input" className="block text-xs font-medium mb-1.5">
              Brand Name (updates live header &amp; exported ad poster)
            </label>
            <input
              id="brand-name-input"
              type="text"
              maxLength={22}
              value={campaign.brandName}
              onChange={(e) => onChange({ ...campaign, brandName: e.target.value })}
              placeholder="ATELIER FORM"
              className={`w-full px-3 py-2 text-sm rounded-md border outline-none transition-colors ${inputStyle}`}
            />
          </div>

          <div>
            <label htmlFor="tagline-input" className="block text-xs font-medium mb-1.5">
              Campaign Tagline
            </label>
            <input
              id="tagline-input"
              type="text"
              maxLength={64}
              value={campaign.collectionTagline}
              onChange={(e) => onChange({ ...campaign, collectionTagline: e.target.value })}
              placeholder="Second-skin intimates crafted for everyday movement"
              className={`w-full px-3 py-2 text-sm rounded-md border outline-none transition-colors ${inputStyle}`}
            />
          </div>

          <div>
            <label htmlFor="price-input" className="block text-xs font-medium mb-1.5">
              Display Price (leave blank for ${defaultPrice})
            </label>
            <input
              id="price-input"
              type="text"
              maxLength={12}
              value={campaign.priceOverride}
              onChange={(e) => onChange({ ...campaign, priceOverride: e.target.value })}
              placeholder={`$${defaultPrice}`}
              className={`w-full px-3 py-2 text-sm font-mono rounded-md border outline-none transition-colors ${inputStyle}`}
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={campaign.showWaistbandLogo}
                onChange={(e) => onChange({ ...campaign, showWaistbandLogo: e.target.checked })}
                className="w-4 h-4 rounded accent-stone-700 cursor-pointer"
              />
              <span className="text-xs font-medium">Weave brand name onto underwear elastic bands</span>
            </label>

            {campaign.showWaistbandLogo && (
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'jacquard', label: 'Jacquard Repeat' },
                    { id: 'centered', label: 'Center Crest' },
                    { id: 'bold', label: 'Bold Logo' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ ...campaign, bandStyle: opt.id })}
                    aria-pressed={campaign.bandStyle === opt.id}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      campaign.bandStyle === opt.id ? primaryBtn : secondaryBtn
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 pt-4">
            <button
              type="button"
              onClick={onExportPoster}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${secondaryBtn}`}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export Ad Poster (PNG)</span>
            </button>

            <button
              type="submit"
              className={`px-5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${primaryBtn}`}
            >
              Done
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
