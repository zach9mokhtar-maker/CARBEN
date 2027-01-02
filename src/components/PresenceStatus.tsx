import React, {useId} from 'react';
import type {PresenceStatus} from '../types';

export interface PresenceStatusMeta {
  id: PresenceStatus;
  labelAr: string;
  labelEn: string;
  color: string;
  pillClass: string;
  activeClass: string;
}

export const PRESENCE_STATUS_OPTIONS: readonly PresenceStatusMeta[] = [
  {
    id: 'available',
    labelAr: 'متاح',
    labelEn: 'Available',
    color: '#10b981',
    pillClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-300',
    activeClass: 'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 shadow-[0_6px_16px_rgba(16,185,129,0.16)] dark:border-emerald-400/40 dark:bg-emerald-400/14 dark:text-emerald-200',
  },
  {
    id: 'away',
    labelAr: 'بعيد',
    labelEn: 'Away',
    color: '#f59e0b',
    pillClass: 'bg-amber-500/12 text-amber-700 dark:bg-amber-400/14 dark:text-amber-300',
    activeClass: 'border-amber-500/45 bg-amber-500/12 text-amber-700 shadow-[0_6px_16px_rgba(245,158,11,0.16)] dark:border-amber-400/40 dark:bg-amber-400/14 dark:text-amber-200',
  },
  {
    id: 'dnd',
    labelAr: 'لا تزعج',
    labelEn: 'Do not disturb',
    color: '#f43f5e',
    pillClass: 'bg-rose-500/12 text-rose-700 dark:bg-rose-400/14 dark:text-rose-300',
    activeClass: 'border-rose-500/45 bg-rose-500/12 text-rose-700 shadow-[0_6px_16px_rgba(244,63,94,0.16)] dark:border-rose-400/40 dark:bg-rose-400/14 dark:text-rose-200',
  },
  {
    id: 'busy',
    labelAr: 'مشغول',
    labelEn: 'Busy',
    color: '#818cf8',
    pillClass: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-400/14 dark:text-indigo-300',
    activeClass: 'border-indigo-500/45 bg-indigo-500/12 text-indigo-700 shadow-[0_6px_16px_rgba(129,140,248,0.18)] dark:border-indigo-400/40 dark:bg-indigo-400/14 dark:text-indigo-200',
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
  size = 14,
  className = '',
}) => {
  const maskId = useId();
  const normalized = normalizePresenceStatus(status);
  const meta = getPresenceStatusMeta(normalized);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      {normalized === 'available' && (
        <circle cx="10" cy="10" r="8.5" fill={meta.color} />
      )}
      {normalized === 'away' && (
        <>
          <mask id={maskId}>
            <rect width="20" height="20" fill="white" />
            <circle cx="6.2" cy="6.2" r="6.1" fill="black" />
          </mask>
          <circle cx="10" cy="10" r="8.5" fill={meta.color} mask={`url(#${maskId})`} />
        </>
      )}
      {normalized === 'dnd' && (
        <>
          <mask id={maskId}>
            <rect width="20" height="20" fill="white" />
            <rect x="4.6" y="8.35" width="10.8" height="3.3" rx="1.65" fill="black" />
          </mask>
          <circle cx="10" cy="10" r="8.5" fill={meta.color} mask={`url(#${maskId})`} />
        </>
      )}
      {normalized === 'busy' && (
        <>
          <mask id={maskId}>
            <rect width="20" height="20" fill="white" />
            <rect x="6.1" y="5.5" width="2.75" height="9" rx="1.375" fill="black" />
            <rect x="11.15" y="5.5" width="2.75" height="9" rx="1.375" fill="black" />
          </mask>
          <circle cx="10" cy="10" r="8.5" fill={meta.color} mask={`url(#${maskId})`} />
        </>
      )}
    </svg>
  );
};

export const OfflinePresenceIcon: React.FC<{size?: number; className?: string}> = ({
  size = 14,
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
    <circle cx="10" cy="10" r="6.4" stroke="#94a3b8" strokeWidth="3.2" />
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
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none ${
        muted
          ? 'bg-black/[0.045] text-[#52607f] dark:bg-white/[0.06] dark:text-slate-300/85'
          : meta.pillClass
      } ${className}`}
    >
      <PresenceStatusIcon status={meta.id} size={11} />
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
                ? 'flex-col items-center justify-center gap-1 rounded-[16px] px-1 py-2 text-[10px]'
                : 'flex-row items-center gap-2.5 rounded-[18px] px-3.5 py-2.5 text-[12.5px]'
            } border font-semibold transition-all duration-200 disabled:opacity-50 ${
              selected
                ? option.activeClass
                : 'border-black/[0.06] bg-white/60 text-[#52607f] hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.09]'
            }`}
          >
            <PresenceStatusIcon status={option.id} size={compact ? 15 : 16} />
            <span className="truncate">{isRtl ? option.labelAr : option.labelEn}</span>
          </button>
        );
      })}
    </div>
  );
};
