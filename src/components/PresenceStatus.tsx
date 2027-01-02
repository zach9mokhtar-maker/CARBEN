import React from 'react';
import type {PresenceStatus} from '../types';

export interface PresenceStatusMeta {
  id: PresenceStatus;
  labelAr: string;
  labelEn: string;
  color: string;
  iconUrl: string;
  badgeClass: string;
  pillClass: string;
  activeClass: string;
  imgClass: string;
}

export const PRESENCE_STATUS_OPTIONS: readonly PresenceStatusMeta[] = [
  {
    id: 'available',
    labelAr: 'متاح',
    labelEn: 'Available',
    color: '#10b981',
    iconUrl: '/assets/status/available.webp',
    badgeClass: 'bg-emerald-500/10 dark:bg-emerald-400/14',
    pillClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-300',
    activeClass: 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-800 shadow-[0_6px_16px_rgba(16,185,129,0.12)] dark:border-emerald-400/35 dark:bg-emerald-400/12 dark:text-emerald-200',
    imgClass: 'dark:brightness-110',
  },
  {
    id: 'away',
    labelAr: 'بعيد',
    labelEn: 'Away',
    color: '#e09f3e',
    iconUrl: '/assets/status/away.webp',
    badgeClass: 'bg-amber-500/10 dark:bg-amber-300/14',
    pillClass: 'bg-amber-500/12 text-amber-700 dark:bg-amber-300/14 dark:text-amber-200',
    activeClass: 'border-amber-500/40 bg-amber-500/[0.08] text-amber-800 shadow-[0_6px_16px_rgba(224,159,62,0.12)] dark:border-amber-300/35 dark:bg-amber-300/12 dark:text-amber-100',
    imgClass: 'dark:brightness-110',
  },
  {
    id: 'dnd',
    labelAr: 'لا تزعج',
    labelEn: 'Do not disturb',
    color: '#d64561',
    iconUrl: '/assets/status/dnd.webp?v=3',
    badgeClass: 'bg-rose-500/10 dark:bg-rose-400/14',
    pillClass: 'bg-rose-600/11 text-rose-700 dark:bg-rose-400/14 dark:text-rose-300',
    activeClass: 'border-rose-500/40 bg-rose-500/[0.08] text-rose-800 shadow-[0_6px_16px_rgba(214,69,97,0.12)] dark:border-rose-400/35 dark:bg-rose-400/12 dark:text-rose-200',
    imgClass: 'dark:brightness-115',
  },
  {
    id: 'busy',
    labelAr: 'مشغول',
    labelEn: 'Busy',
    color: '#4756b0',
    iconUrl: '/assets/status/busy.webp?v=2',
    badgeClass: 'bg-indigo-500/10 dark:bg-indigo-300/18',
    pillClass: 'bg-[#1f2c56]/10 text-[#1f2c56] dark:bg-indigo-400/16 dark:text-indigo-200',
    activeClass: 'border-indigo-500/35 bg-indigo-500/[0.08] text-[#141d3c] shadow-[0_6px_16px_rgba(71,86,176,0.14)] dark:border-indigo-300/35 dark:bg-indigo-400/14 dark:text-indigo-100',
    imgClass: 'dark:brightness-150 dark:saturate-110',
  },
];

export function getPresenceStatusMeta(status?: PresenceStatus): PresenceStatusMeta {
  return PRESENCE_STATUS_OPTIONS.find((item) => item.id === status) || PRESENCE_STATUS_OPTIONS[0];
}

export function normalizePresenceStatus(status?: PresenceStatus): PresenceStatus {
  if (status === 'away' || status === 'dnd' || status === 'busy') return status;
  return 'available';
}

interface PresenceStatusIconProps {
  status?: PresenceStatus;
  size?: number;
  className?: string;
}

export const PresenceStatusIcon: React.FC<PresenceStatusIconProps> = ({
  status = 'available',
  size = 18,
  className = '',
}) => {
  const normalized = normalizePresenceStatus(status);
  if (normalized === 'dnd') {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`shrink-0 text-[#d64561] dark:text-rose-300 pointer-events-none select-none ${className}`}
        aria-hidden="true"
      >
        {/* Minimalist composed head */}
        <circle cx="12" cy="6.5" r="3.5" />
        <circle cx="10.8" cy="6" r="0.4" fill="currentColor" stroke="none" />
        <circle cx="13.2" cy="6" r="0.4" fill="currentColor" stroke="none" />
        <path d="M10.8 7.8h2.4" />
        {/* Flat hand slicing horizontally across the neck (Jonah Hill "cut it out" pose) */}
        <path d="M6.5 14.5h8.2c.8 0 1.3-.5 1.3-1.1 0-.6-.5-1.1-1.3-1.1H11.5l1.1-1.6c.3-.5.1-1.1-.4-1.4-.5-.3-1.1-.1-1.4.4l-2.3 2.8c-.5.5-1 .7-1.7.7H5.5v2.6h1c.7 0 1.4.2 2.1.2h5.2c.6 0 1-.4 1-1s-.4-1-1-1" />
        {/* Subtle horizontal motion slash lines */}
        <path d="M4.5 16.8h4M15.5 16.8h4" opacity="0.55" />
      </svg>
    );
  }
  const meta = getPresenceStatusMeta(normalized);
  return (
    <img
      src={meta.iconUrl}
      alt=""
      width={size}
      height={size}
      draggable={false}
      style={{width: size, height: size}}
      className={`shrink-0 object-contain pointer-events-none select-none ${meta.imgClass} ${className}`}
      aria-hidden="true"
    />
  );
};

export const OfflinePresenceIcon: React.FC<{size?: number; className?: string}> = ({
  size = 11,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <circle cx="10" cy="10" r="6" stroke="#94a3b8" strokeWidth="3.2" />
  </svg>
);

interface PresenceStatusBadgeProps {
  status?: PresenceStatus;
  isRtl: boolean;
  muted?: boolean;
  className?: string;
}

export const PresenceStatusBadge: React.FC<PresenceStatusBadgeProps> = ({
  status = 'available',
  isRtl,
  muted = false,
  className = '',
}) => {
  const meta = getPresenceStatusMeta(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full py-0.5 ps-2 pe-2.5 text-[11px] font-semibold leading-[1.35] ${
        muted
          ? 'bg-black/[0.045] text-[#52607f] dark:bg-white/[0.06] dark:text-slate-300/85'
          : meta.pillClass
      } ${className}`}
    >
      <PresenceStatusIcon status={meta.id} size={15} />
      <span>{isRtl ? meta.labelAr : meta.labelEn}</span>
    </span>
  );
};

interface PresenceStatusPickerProps {
  value?: PresenceStatus;
  onChange: (next: PresenceStatus) => void;
  isRtl: boolean;
  disabled?: boolean;
  compact?: boolean;
}

export const PresenceStatusPicker: React.FC<PresenceStatusPickerProps> = ({
  value = 'available',
  onChange,
  isRtl,
  disabled = false,
  compact = false,
}) => {
  const current = normalizePresenceStatus(value);

  return (
    <div
      role="radiogroup"
      aria-label={isRtl ? 'حالة الملف الشخصي' : 'Profile status'}
      className={compact ? 'grid grid-cols-4 gap-1.5' : 'grid grid-cols-2 gap-2'}
    >
      {PRESENCE_STATUS_OPTIONS.map((option) => {
        const selected = current === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(option.id)}
            className={`corben-action-tap flex ${
              compact
                ? 'flex-col items-center justify-center gap-1 rounded-[16px] px-1 py-2 text-[10.5px]'
                : 'flex-row items-center gap-2.5 rounded-[18px] px-3 py-2 text-[12.5px]'
            } border font-semibold transition-all duration-200 disabled:opacity-50 ${
              selected
                ? option.activeClass
                : 'border-black/[0.06] bg-white/60 text-[#52607f] hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.09]'
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${option.badgeClass}`}
            >
              <PresenceStatusIcon status={option.id} size={option.id === 'dnd' ? 18 : 20} />
            </span>
            <span className="truncate leading-[1.35]">{isRtl ? option.labelAr : option.labelEn}</span>
          </button>
        );
      })}
    </div>
  );
};
