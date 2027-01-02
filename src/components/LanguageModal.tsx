import React from 'react';
import {Check, Globe, X} from 'lucide-react';
import {SUPPORTED_LANGUAGES, type TranslationKeys} from '../i18n';
import {useSwipeDownDismiss} from '../hooks/useSwipeGestures';

interface LanguageModalProps {
  open: boolean;
  currentLang: string;
  onSelect: (code: string) => void;
  onClose: () => void;
  t: TranslationKeys;
}

export const LanguageModal: React.FC<LanguageModalProps> = ({open, currentLang, onSelect, onClose, t}) => {
  const sheetSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: open,
    onDismiss: onClose,
  });

  if (!open) return null;

  return (
    <div
      ref={sheetSwipe.backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]"
      onClick={onClose}
    >
      <div
        ref={sheetSwipe.sheetRef}
        {...sheetSwipe.handlers}
        className="corben-modal-panel w-full sm:max-w-md max-h-[82vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white border border-black/5 dark:border-white/10 shadow-2xl overflow-hidden touch-pan-y will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-[#1fa095]" />
            <h2 className="text-lg font-bold">{t.language}</h2>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto corben-scroll p-3 grid grid-cols-1 gap-1.5">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = lang.code === currentLang;
            return (
              <button
                key={lang.code}
                onClick={() => {
                  onSelect(lang.code);
                  onClose();
                }}
                className={`flex items-center justify-between px-4 min-h-[48px] rounded-2xl text-sm font-medium transition ${
                  active
                    ? 'bg-[#161f3d] text-white dark:bg-[#e7ebf4] dark:text-[#141d3c] shadow-sm'
                    : 'hover:bg-slate-200/70 dark:hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span>{lang.label}</span>
                  <span className={`text-xs opacity-60 tabular-nums`}>{lang.dir.toUpperCase()}</span>
                </span>
                {active && <Check className="w-4 h-4" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
