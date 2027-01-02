import React from 'react';
import type {PresenceStatus} from '../types';

export interface PresenceStatusMeta {
  id: PresenceStatus;
  labelAr: string;
  labelEn: string;
  color: string;
  iconUrl: string;
  pickerSize: number;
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
    iconUrl: '/assets/status/available.webp?v=7',
    pickerSize: 16,
    badgeClass: 'bg-emerald-500/10 ring-1 ring-emerald-500/20 dark:bg-emerald-400/12 dark:ring-emerald-400/25',
    pillClass: 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-300',
    activeClass: 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-800 shadow-[0_6px_16px_rgba(16,185,129,0.12)] dark:border-emerald-400/35 dark:bg-emerald-400/12 dark:text-emerald-200',
    imgClass: 'dark:brightness-120 dark:saturate-110',
  },
  {
    id: 'away',
    labelAr: 'بعيد',
    labelEn: 'Away',
    color: '#d99b38',
    iconUrl: '/assets/status/away.webp?v=7',
    pickerSize: 14,
    badgeClass: 'bg-amber-500/10 ring-1 ring-amber-500/22 dark:bg-amber-300/12 dark:ring-amber-300/25',
    pillClass: 'bg-amber-500/10 text-amber-700 dark:bg-amber-300/14 dark:text-amber-200',
    activeClass: 'border-amber-500/40 bg-amber-500/[0.08] text-amber-800 shadow-[0_6px_16px_rgba(217,155,56,0.12)] dark:border-amber-300/35 dark:bg-amber-300/12 dark:text-amber-100',
    imgClass: 'dark:brightness-125 dark:saturate-110',
  },
  {
    id: 'dnd',
    labelAr: 'لا تزعج',
    labelEn: 'Do not disturb',
    color: '#d64561',
    iconUrl: '/assets/status/dnd.webp?v=9',
    pickerSize: 14,
    badgeClass: 'bg-rose-500/10 ring-1 ring-rose-500/20 dark:bg-rose-400/12 dark:ring-rose-400/25',
    pillClass: 'bg-rose-600/10 text-rose-700 dark:bg-rose-400/14 dark:text-rose-300',
    activeClass: 'border-rose-500/40 bg-rose-500/[0.08] text-rose-800 shadow-[0_6px_16px_rgba(214,69,97,0.12)] dark:border-rose-400/35 dark:bg-rose-400/12 dark:text-rose-200',
    imgClass: 'dark:brightness-125 dark:saturate-110',
  },
  {
    id: 'busy',
    labelAr: 'مشغول',
    labelEn: 'Busy',
    color: '#3b4b9c',
    iconUrl: '/assets/status/busy.webp?v=7',
    pickerSize: 14,
    badgeClass: 'bg-[#1f2c56]/[0.08] ring-1 ring-[#1f2c56]/18 dark:bg-indigo-400/14 dark:ring-indigo-300/25',
    pillClass: 'bg-[#1f2c56]/10 text-[#1f2c56] dark:bg-indigo-400/16 dark:text-indigo-200',
    activeClass: 'border-[#1f2c56]/35 bg-[#1f2c56]/[0.08] text-[#141d3c] shadow-[0_6px_16px_rgba(31,44,86,0.14)] dark:border-indigo-300/35 dark:bg-indigo-400/14 dark:text-indigo-100',
    imgClass: 'dark:brightness-175 dark:saturate-110',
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
  size = 20,
  className = '',
}) => {
  const meta = getPresenceStatusMeta(normalizePresenceStatus(status));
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
    <circle cx="10" cy="10" r="6.5" fill="#e6cf7a" stroke="#bfa54a" strokeWidth="1.2" />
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
      <PresenceStatusIcon status={meta.id} size={meta.id === 'available' ? 14 : 12} />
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
      data-no-swipe
      aria-label={isRtl ? 'حالة الملف الشخصي' : 'Profile status'}
      className={compact ? 'grid grid-cols-4 gap-1.5' : 'grid grid-cols-2 gap-2'}
    >
      {PRESENCE_STATUS_OPTIONS.map((option) => {
        const selected = current === option.id;
        const fullLabel = isRtl ? option.labelAr : option.labelEn;
        return (
          <button
            key={option.id}
            type="button"
            data-no-swipe
            role="radio"
            aria-checked={selected}
            aria-label={fullLabel}
            title={fullLabel}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              onChange(option.id);
            }}
            className={`corben-action-tap flex min-w-0 w-full overflow-hidden ${
              compact
                ? 'flex-col items-center justify-center gap-1 rounded-[16px] px-0.5 py-2 text-[9px] min-[390px]:text-[9.5px] leading-[1.15] tracking-[-0.02em]'
                : 'flex-row items-center gap-2.5 rounded-[18px] px-3 py-2 text-[12.5px]'
            } border font-semibold transition-all duration-200 disabled:opacity-50 ${
              selected
                ? option.activeClass
                : 'border-black/[0.06] bg-white/60 text-[#52607f] hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.09]'
            }`}
          >
            <PresenceStatusIcon status={option.id} size={option.pickerSize} />
            <span className={compact ? 'max-w-full text-center whitespace-nowrap leading-[1.15]' : 'max-w-full truncate leading-tight'}>
              {fullLabel}
            </span>
          </button>
        );
      })}
    </div>
  );
};
