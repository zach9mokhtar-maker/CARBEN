import React, {useEffect, useState} from 'react';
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
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const langOption = getLanguageOption(lang);
  const isRtl = langOption.dir === 'rtl';
  const drawerSwipe = useHorizontalDismiss<HTMLElement>({
    isRtl,
    enabled: open && !confirmSignOut,
    edgeOnly: false,
    direction: 'drawer-close',
    onComplete: onClose,
  });

  useEffect(() => {
    if (!open) setConfirmSignOut(false);
  }, [open]);

  if (!open) return null;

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
        className={`relative z-10 h-full w-[min(344px,88vw)] flex flex-col overflow-hidden shadow-2xl border-e border-white/10 will-change-transform ${
          theme === 'dark' ? 'bg-[#1c2444] text-white' : 'bg-[#eef1f7] text-[#141d3c]'
        }`}
        style={{
          animation: `${isRtl ? 'slideInRight' : 'slideInLeft'} 200ms cubic-bezier(0.22, 1, 0.36, 1)`,
          touchAction: 'pan-y',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Top Header */}
          <div className="shrink-0 px-4 pt-5 pb-4 pt-safe border-b border-black/10 dark:border-white/10">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col items-start min-w-0">
                <Avatar name={user.displayName} color={user.avatarColor} size={52} online presenceStatus={user.presenceStatus} src={user.avatarUrl} />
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
                <PresenceStatusBadge status={normalizePresenceStatus(user.presenceStatus)} isRtl={isRtl} className="mt-2" />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="corben-metal-icon w-10 h-10 rounded-2xl flex items-center justify-center"
                  aria-label={t.theme}
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="corben-metal-icon w-10 h-10 rounded-2xl flex items-center justify-center"
                  aria-label={t.close}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {onUpdatePresenceStatus && (
              <div className="mt-3.5 -mx-1" data-no-swipe>
                <PresenceStatusPicker
                  compact
                  value={user.presenceStatus}
                  isRtl={isRtl}
                  onChange={(nextStatus) => {
                    onUpdatePresenceStatus(nextStatus);
                    onClose();
                  }}
                />
              </div>
            )}
          </div>

          {/* Primary metallic button stack */}
          <div className="flex-1 min-h-0 p-3.5 space-y-2.5 overflow-y-auto corben-scroll">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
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
              type="button"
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
              type="button"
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
              type="button"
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
        <div className="shrink-0 p-3.5 pb-safe border-t border-black/10 dark:border-white/10 space-y-3">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setConfirmSignOut(true);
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

      {confirmSignOut && (
        <div
          data-no-swipe
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          onClick={(e) => {
            e.stopPropagation();
            setConfirmSignOut(false);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="corben-signout-title"
            data-no-swipe
            className="corben-modal-panel w-full max-w-sm rounded-[22px] border border-white/70 bg-[#edf0f6]/95 p-5 text-[#141d3c] shadow-2xl dark:border-white/15 dark:bg-[#141d3c]/95 dark:text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="corben-signout-title" className="text-base font-bold">
              {isRtl ? 'تأكيد تسجيل الخروج' : 'Sign out?'}
            </h3>
            <p className="mt-2 text-sm opacity-75 leading-relaxed">
              {isRtl
                ? 'هل أنت متأكد أنك تريد تسجيل الخروج من حسابك؟'
                : 'Are you sure you want to sign out of your account?'}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSignOut(false)}
                className="min-h-[42px] rounded-2xl border border-black/10 dark:border-white/15 px-4 text-sm font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmSignOut(false);
                  onClose();
                  onSignOut();
                }}
                className="corben-logout-btn min-h-[42px] rounded-2xl px-4 text-sm font-bold"
              >
                {t.signOut}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
