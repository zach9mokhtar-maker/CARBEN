import React, {useEffect, useRef, useState} from 'react';
import {Globe, LogOut, Moon, Share2, Sun, Users, X} from 'lucide-react';
import {FluidCallsIcon, FluidContactsIcon, FluidSettingsIcon} from './FluidIcons';
import {Avatar} from './Avatar';
import {PresenceStatusBadge, PresenceStatusPicker, normalizePresenceStatus} from './PresenceStatus';
import {CorbenLogo} from './CorbenLogo';
import {PWAInstallButton} from './PWAInstallButton';
import {useHorizontalDismiss} from '../hooks/useSwipeGestures';
import {getLanguageOption, type TranslationKeys} from '../i18n';
import type {PresenceStatus, PublicUser, ThemeMode} from '../types';

interface SideDrawerProps {
  open: boolean;
  user: PublicUser;
  lang: string;
  theme: ThemeMode;
  t: TranslationKeys;
  onClose: () => void;
  onToggleTheme: () => void;
  onNewGroup: () => void;
  onOpenContacts: () => void;
  onOpenCalls: () => void;
  onOpenLanguage: () => void;
  onOpenSettings: () => void;
  onShareApp: () => void;
  onSignOut: () => void;
  onUpdatePresenceStatus?: (status: PresenceStatus) => void;
}

export const SideDrawer: React.FC<SideDrawerProps> = ({
  open,
  user,
  lang,
  theme,
  t,
  onClose,
  onToggleTheme,
  onNewGroup,
  onOpenContacts,
  onOpenCalls,
  onOpenLanguage,
  onOpenSettings,
  onShareApp,
  onSignOut,
  onUpdatePresenceStatus,
}) => {
  const [optimisticStatus, setOptimisticStatus] = useState<PresenceStatus | undefined>(user.presenceStatus);
  const lastLocalTapAtRef = useRef(0);
  const langOption = getLanguageOption(lang);
  const isRtl = langOption.dir === 'rtl';
  const drawerSwipe = useHorizontalDismiss<HTMLElement>({
    isRtl,
    enabled: open,
    edgeOnly: false,
    direction: 'drawer-close',
    onComplete: onClose,
  });

  useEffect(() => {
    if (!open) {
      setOptimisticStatus(user.presenceStatus);
      return;
    }
    if (lastLocalTapAtRef.current > 0 && Date.now() - lastLocalTapAtRef.current < 350) {
      return;
    }
    setOptimisticStatus(user.presenceStatus);
  }, [open, user.presenceStatus]);

  if (!open) return null;

  const activeStatus = optimisticStatus ?? user.presenceStatus;

  const items = [
    {icon: <Users className="w-5 h-5" />, label: t.newGroup, onClick: onNewGroup},
    {icon: <FluidContactsIcon className="w-[21px] h-[21px]" />, label: t.contacts, onClick: onOpenContacts},
    {icon: <FluidCallsIcon className="w-[21px] h-[21px]" />, label: t.calls, onClick: onOpenCalls},
  ];

  return (
    <div className="fixed inset-0 z-50 flex" onClick={onClose}>
      {/* Subtle blurred backdrop */}
      <div
        ref={drawerSwipe.backdropRef}
        className="fixed inset-0 bg-black/45 backdrop-blur-[3px] will-change-[opacity]"
      />

      {/* Drawer Panel matching screenshot 11 */}
      <aside
        ref={drawerSwipe.panelRef}
        {...drawerSwipe.handlers}
        className={`relative z-10 h-full w-[min(344px,88vw)] flex flex-col justify-between shadow-2xl border-e border-white/10 will-change-transform ${
          theme === 'dark' ? 'bg-[#1c2444] text-white' : 'bg-[#eef1f7] text-[#141d3c]'
        }`}
        style={{
          animation: `${isRtl ? 'slideInRight' : 'slideInLeft'} 200ms cubic-bezier(0.22, 1, 0.36, 1)`,
          touchAction: 'pan-y',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          {/* Top Header */}
          <div className="px-4 pt-5 pb-4 pt-safe border-b border-black/10 dark:border-white/10">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col items-start min-w-0">
                <Avatar name={user.displayName} color={user.avatarColor} size={52} online presenceStatus={activeStatus} src={user.avatarUrl} />
                <div className="mt-3 flex items-center gap-2 min-w-0">
                  <span className="text-base font-bold truncate">{user.displayName}</span>
                  <span
                    aria-hidden="true"
                    className="w-3 h-3 rounded-full bg-[#f5ebca] shrink-0 shadow-[0_0_8px_rgba(245,235,202,0.55)]"
                  />
                </div>
                <span className="text-xs opacity-65 truncate max-w-full mt-0.5 tabular-nums" dir="ltr">
                  {user.identifier}
                </span>
                <PresenceStatusBadge status={normalizePresenceStatus(activeStatus)} isRtl={isRtl} className="mt-2" />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={onToggleTheme}
                  className="corben-metal-icon w-10 h-10 rounded-2xl flex items-center justify-center"
                  aria-label={t.theme}
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
                <button
                  onClick={onClose}
                  className="corben-metal-icon w-10 h-10 rounded-2xl flex items-center justify-center"
                  aria-label={t.close}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {onUpdatePresenceStatus && (
              <div className="mt-3.5 -mx-1">
                <PresenceStatusPicker
                  compact
                  value={activeStatus}
                  isRtl={isRtl}
                  onChange={(nextStatus) => {
                    lastLocalTapAtRef.current = Date.now();
                    setOptimisticStatus(nextStatus);
                    onUpdatePresenceStatus(nextStatus);
                  }}
                />
              </div>
            )}
          </div>

          {/* Primary metallic button stack */}
          <div className="p-3.5 space-y-2.5 overflow-y-auto corben-scroll max-h-[calc(100vh-260px)]">
            {items.map((item) => (
              <button
                key={item.label}
                onClick={() => {
                  onClose();
                  item.onClick();
                }}
                className="corben-metal-btn w-full min-h-[52px] rounded-2xl px-4 flex items-center gap-3 text-[15px] font-bold"
              >
                <span className="opacity-85 shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </button>
            ))}

            <div className="h-1.5" />

            <button
              onClick={() => {
                onClose();
                onOpenLanguage();
              }}
              className="corben-metal-btn w-full min-h-[52px] rounded-2xl px-4 flex items-center justify-between gap-2 text-[15px] font-bold"
            >
              <span className="flex items-center gap-3">
                <Globe className="w-5 h-5 opacity-85" />
                <span>{t.language}</span>
              </span>
              <span className="px-3 py-1 rounded-full bg-[#172041] text-white text-xs font-semibold">
                {langOption.label}
              </span>
            </button>

            <button
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              className="corben-metal-btn w-full min-h-[52px] rounded-2xl px-4 flex items-center gap-3 text-[15px] font-bold"
            >
              <FluidSettingsIcon className="w-[21px] h-[21px] opacity-85" />
              <span>{t.settings}</span>
            </button>

            <button
              onClick={() => {
                onClose();
                onShareApp();
              }}
              className="corben-metal-btn w-full min-h-[52px] rounded-2xl px-4 flex items-center gap-3 text-[15px] font-bold"
            >
              <Share2 className="w-5 h-5 opacity-85" />
              <span className="truncate">{t.shareApp}</span>
            </button>

            <PWAInstallButton t={t} variant="drawer" />
          </div>
        </div>

        {/* Bottom Sign Out + Brand Bar */}
        <div className="p-3.5 pb-safe border-t border-black/10 dark:border-white/10 space-y-3">
          <button
            onClick={() => {
              onClose();
              onSignOut();
            }}
            className="corben-logout-btn w-full min-h-[50px] rounded-2xl px-4 flex items-center justify-center gap-2.5 text-[15px] font-bold"
          >
            <LogOut className="w-5 h-5" />
            <span>{t.signOut}</span>
          </button>

          <div className="flex items-center justify-between px-1.5 pt-0.5">
            <div className="flex items-center gap-2">
              <CorbenLogo size={28} />
              <span className="font-brand text-xs font-extrabold tracking-[0.14em] opacity-90">CORBEN</span>
            </div>
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-full bg-[#f5ebca] shadow-[0_0_6px_rgba(245,235,202,0.7)]"
            />
          </div>
        </div>
      </aside>
    </div>
  );
};
