import React, {useState} from 'react';
import {Check, Copy, Download, ExternalLink, Mail, MessageCircle, Send, Share2, X} from 'lucide-react';
import type {SharePayload} from '../types';
import type {TranslationKeys} from '../i18n';
import {buildExternalShareUrl, safeUrl} from '../utils/share';
import {useSwipeDownDismiss} from '../hooks/useSwipeGestures';

interface ShareModalProps {
  payload: SharePayload | null;
  onClose: () => void;
  t: TranslationKeys;
}

export const ShareModal: React.FC<ShareModalProps> = ({payload, onClose, t}) => {
  const [copied, setCopied] = useState(false);
  const sheetSwipe = useSwipeDownDismiss<HTMLDivElement>({
    enabled: Boolean(payload),
    onDismiss: onClose,
  });

  if (!payload) return null;

  const fullText = [payload.text, payload.url].filter(Boolean).join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const openExternal = (target: 'whatsapp' | 'telegram' | 'email') => {
    const href = safeUrl(buildExternalShareUrl(target, payload));
    if (href === '#') return;
    const anchor = document.createElement('a');
    anchor.href = href;
    if (target !== 'email') {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <div
      ref={sheetSwipe.backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 will-change-[opacity]"
      onClick={onClose}
    >
      <div
        ref={sheetSwipe.sheetRef}
        {...sheetSwipe.handlers}
        className="corben-modal-panel w-full sm:max-w-md rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white border border-black/5 dark:border-white/10 shadow-2xl overflow-hidden touch-pan-y will-change-transform"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Share2 className="w-5 h-5 text-[#141d3c] dark:text-[#eef1f6]" />
            <h2 className="text-lg font-bold">{t.shareExternal}</h2>
          </div>
          <button
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10 transition"
            aria-label={t.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-2xl bg-slate-200/60 dark:bg-white/5 px-4 py-3 text-sm break-words line-clamp-4">
            {fullText}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={() => openExternal('whatsapp')}
              className="flex flex-col items-center gap-2 py-3 px-2 rounded-2xl bg-[#25D366]/12 hover:bg-[#25D366]/20 text-[#15803d] dark:text-[#4ade80] transition min-h-[82px] justify-center"
            >
              <MessageCircle className="w-6 h-6" />
              <span className="text-xs font-semibold whitespace-nowrap">{t.whatsapp}</span>
            </button>

            <button
              onClick={() => openExternal('telegram')}
              className="flex flex-col items-center gap-2 py-3 px-2 rounded-2xl bg-[#229ED9]/12 hover:bg-[#229ED9]/20 text-[#0369a1] dark:text-[#38bdf8] transition min-h-[82px] justify-center"
            >
              <Send className="w-6 h-6" />
              <span className="text-xs font-semibold whitespace-nowrap">{t.telegram}</span>
            </button>

            <button
              onClick={() => openExternal('email')}
              className="flex flex-col items-center gap-2 py-3 px-2 rounded-2xl bg-slate-500/12 hover:bg-slate-500/20 text-[#141d3c] dark:text-slate-200 transition min-h-[82px] justify-center"
            >
              <Mail className="w-6 h-6" />
              <span className="text-xs font-semibold whitespace-nowrap">{t.emailShare}</span>
            </button>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              onClick={handleCopy}
              className="corben-metal-btn w-full min-h-[48px] rounded-2xl font-semibold text-sm flex items-center justify-center gap-2"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? t.copied : payload.url && !payload.text ? t.copyLink : t.copyText}</span>
            </button>

            {payload.file && (
              <a
                href={safeUrl(payload.file.url)}
                download={payload.file.name}
                className="w-full min-h-[46px] rounded-2xl font-medium text-sm flex items-center justify-center gap-2 border border-slate-300/70 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 transition"
              >
                <Download className="w-4 h-4" />
                <span>{t.download}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-60" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
