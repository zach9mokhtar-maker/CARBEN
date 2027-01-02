import React, {useEffect, useRef, useState} from 'react';
import {Globe, Image as ImageIcon, ShieldCheck, Users, Video, X} from 'lucide-react';
import {CorbenDotIcon, CorbenLogo} from './CorbenLogo';
import {getLanguageOption, type TranslationKeys} from '../i18n';
import type {ThemeMode} from '../types';

interface OnboardingScreenProps {
  lang: string;
  theme: ThemeMode;
  t: TranslationKeys;
  onStart: () => void;
  onOpenLanguage: () => void;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({lang, t, onStart, onOpenLanguage}) => {
  const [slide, setSlide] = useState(0);
  const [showTerms, setShowTerms] = useState(false);
  const [exiting, setExiting] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const langOption = getLanguageOption(lang);
  const isDark = false;

  const slides = [
    {
      id: 'brand',
      kind: 'brand' as const,
      title: 'CORBEN',
      desc: t.tagline,
      sub: t.subtagline,
    },
    {
      id: 'privacy',
      kind: 'icon' as const,
      bg: 'bg-[#1a2244] shadow-[0_18px_36px_rgba(22,31,61,0.38)]',
      icon: <ShieldCheck className="w-14 h-14 text-[#f8f5e9]" strokeWidth={1.8} />,
      title: t.slide2Title,
      desc: t.slide2Desc,
    },
    {
      id: 'media',
      kind: 'icon' as const,
      bg: 'bg-[#ec8f38] shadow-[0_18px_36px_rgba(236,143,56,0.36)]',
      icon: <ImageIcon className="w-14 h-14 text-white" strokeWidth={1.8} />,
      title: t.slide3Title,
      desc: t.slide3Desc,
    },
    {
      id: 'groups',
      kind: 'icon' as const,
      bg: 'bg-[#7362e8] shadow-[0_18px_36px_rgba(115,98,232,0.38)]',
      icon: <Users className="w-14 h-14 text-white" strokeWidth={1.8} />,
      title: t.slide4Title,
      desc: t.slide4Desc,
    },
    {
      id: 'calls',
      kind: 'icon' as const,
      bg: 'bg-[#35c759] shadow-[0_18px_36px_rgba(53,199,89,0.36)]',
      icon: <Video className="w-14 h-14 text-white" strokeWidth={1.8} />,
      title: t.slide5Title,
      desc: t.slide5Desc,
    },
    {
      id: 'language',
      kind: 'icon' as const,
      bg: 'bg-[#1fa095] shadow-[0_18px_36px_rgba(31,160,149,0.36)]',
      icon: <Globe className="w-14 h-14 text-white" strokeWidth={1.8} />,
      title: t.slide6Title,
      desc: t.slide6Desc,
    },
  ];

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 42) return;
    const dirMult = langOption.dir === 'rtl' ? -1 : 1;
    if (dx * dirMult < 0) {
      setSlide((s) => Math.min(slides.length - 1, s + 1));
    } else {
      setSlide((s) => Math.max(0, s - 1));
    }
  };

  const current = slides[slide];
  const handleStart = () => {
    if (exiting) return;
    setExiting(true);
    exitTimer.current = setTimeout(onStart, 180);
  };

  useEffect(() => () => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
  }, []);

  return (
    <div
      className={`corben-onboarding-screen min-h-screen w-full flex flex-col justify-between corben-light-canvas text-[#141d3c] ${exiting ? 'corben-onboarding-exit' : ''}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Top Language Control */}
      <header className="w-full max-w-2xl mx-auto flex items-center justify-between px-5 pt-5 pb-2 pt-safe">
        <button
          onClick={onOpenLanguage}
          className="inline-flex items-center gap-2 min-h-[44px] px-3 text-sm font-medium text-[#1b2444]/80 hover:opacity-75 transition rounded-full"
        >
          <Globe className="w-4 h-4" />
          <span>{langOption.label}</span>
        </button>
        <div />
      </header>

      {/* Main Slide Stage */}
      <main className="flex-1 w-full max-w-lg mx-auto px-6 flex flex-col items-center justify-center text-center select-none py-6">
        <div key={current.id} className="flex flex-col items-center corben-screen-pane">
          {current.kind === 'brand' ? (
            <div className="mb-8">
              <CorbenLogo size={160} />
            </div>
          ) : (
            <div className={`w-28 h-28 rounded-full flex items-center justify-center mb-10 ${current.bg}`}>
              {current.icon}
            </div>
          )}

          <h1
            className={`${
              current.kind === 'brand'
                ? 'font-brand text-4xl sm:text-5xl font-extrabold tracking-tight'
                : 'text-3xl sm:text-4xl font-bold'
            } text-[#121a36] mb-4 text-balance`}
          >
            {current.title}
          </h1>

          <p className="text-lg sm:text-xl font-semibold text-[#182246]/90 max-w-sm leading-relaxed">
            {current.desc}
          </p>

          {current.sub && (
            <p className="mt-3 text-sm sm:text-base text-[#182246]/70">
              {current.sub}
            </p>
          )}
        </div>
      </main>

      {/* Bottom Dots + CTA */}
      <footer className="w-full max-w-md mx-auto px-6 pb-8 pb-safe flex flex-col items-center gap-6">
        <div className="flex items-center justify-center gap-2.5" role="tablist" aria-label="Onboarding slides">
          {slides.map((s, idx) => (
            <button
              key={s.id}
              onClick={() => setSlide(idx)}
              className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#161f3d]"
              aria-label={`Slide ${idx + 1}`}
              aria-selected={idx === slide}
              role="tab"
            >
              <CorbenDotIcon active={idx === slide} dark={isDark} />
            </button>
          ))}
        </div>

        <button
          onClick={handleStart}
          disabled={exiting}
          className="corben-metal-btn w-full min-h-[58px] rounded-full text-lg font-bold tracking-tight"
        >
          {t.startMessaging}
        </button>

        <button
          onClick={() => setShowTerms(true)}
          className="text-xs font-medium text-[#182246]/75 hover:text-[#182246] transition py-1"
        >
          {t.termsFooter}
        </button>
      </footer>

      {showTerms && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          onClick={() => setShowTerms(false)}
        >
          <div
            className="w-full max-w-md rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white p-6 shadow-2xl border border-black/5 dark:border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold">{t.termsFooter}</h2>
              <button
                onClick={() => setShowTerms(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              <p>يضمن CORBEN أن كل محادثة خاصة أو مجموعة محمية بحيث لا يمكن لأي مستخدم غير عضو فيها قراءة رسائلها.</p>
              <p>تُحفظ كلمات المرور مشفرة على الخادم، وتقتصر المرفقات على 5 ميجابايت كحد أقصى لكل ملف.</p>
              <p>تدعم المكالمات الصوتية والمرئية الاتصال المباشر بين المتصفحات عبر WebRTC مع التحكم الكامل بالكاميرا والميكروفون.</p>
            </div>
            <button
              onClick={() => setShowTerms(false)}
              className="corben-metal-btn mt-6 w-full min-h-[48px] rounded-2xl font-semibold text-sm"
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
