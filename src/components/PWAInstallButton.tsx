import React, {useState} from 'react';
import {Download, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import type {TranslationKeys} from '../i18n';

interface PWAInstallButtonProps {
  t: TranslationKeys;
  variant?: 'drawer' | 'compact';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({t, variant = 'drawer'}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        onClick={handleClick}
        className={
          variant === 'drawer'
            ? 'corben-metal-btn w-full min-h-[50px] rounded-2xl px-4 flex items-center justify-center gap-2.5 text-sm font-semibold'
            : 'corben-metal-icon min-h-[42px] px-3 rounded-full flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-4 h-4" />
        <span>{t.installApp}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white p-6 shadow-2xl border border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold">{t.installApp}</h3>
              <button
                onClick={() => setShowIOSGuide(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari، ثم اختر{' '}
              <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
            </p>
            <button
              onClick={() => setShowIOSGuide(false)}
              className="corben-metal-btn mt-5 w-full min-h-[46px] rounded-2xl font-semibold text-sm"
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 inset-x-0 flex justify-center pointer-events-none z-50 px-4">
      <div className="pointer-events-auto rounded-full bg-amber-600 text-white px-4 py-2 text-xs font-semibold shadow-lg">
        وضع عدم الاتصال — جارٍ عرض البيانات المحفوظة
      </div>
    </div>
  );
};
