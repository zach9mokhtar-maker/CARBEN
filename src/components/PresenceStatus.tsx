import React from 'react';
import type {PresenceStatus} from '../types';

export interface PresenceStatusMeta {
  id: PresenceStatus;
  labelAr: string;
  labelEn: string;
  color: string;
  iconClass: string;
  badgeClass: string;
  pillClass: string;
  activeClass: string;
}

export const PRESENCE_STATUS_OPTIONS: readonly PresenceStatusMeta[] = [
  {
    id: 'available',
    labelAr: 'متاح',
    labelEn: 'Available',
    color: '#10b981',
    iconClass: 'text-emerald-600 dark:text-emerald-300',
    badgeClass: 'bg-emerald-500/10 ring-1 ring-emerald-500/20 dark:bg-emerald-400/12 dark:ring-emerald-400/25',
    pillClass: 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-300',
    activeClass: 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-800 shadow-[0_6px_16px_rgba(16,185,129,0.12)] dark:border-emerald-400/35 dark:bg-emerald-400/12 dark:text-emerald-200',
  },
  {
    id: 'away',
    labelAr: 'بعيد',
    labelEn: 'Away',
    color: '#d99b38',
    iconClass: 'text-amber-600 dark:text-amber-200',
    badgeClass: 'bg-amber-500/10 ring-1 ring-amber-500/22 dark:bg-amber-300/12 dark:ring-amber-300/25',
    pillClass: 'bg-amber-500/10 text-amber-700 dark:bg-amber-300/14 dark:text-amber-200',
    activeClass: 'border-amber-500/40 bg-amber-500/[0.08] text-amber-800 shadow-[0_6px_16px_rgba(217,155,56,0.12)] dark:border-amber-300/35 dark:bg-amber-300/12 dark:text-amber-100',
  },
  {
    id: 'dnd',
    labelAr: 'لا تزعج',
    labelEn: 'Do not disturb',
    color: '#d64561',
    iconClass: 'text-[#d64561] dark:text-rose-300',
    badgeClass: 'bg-rose-500/10 ring-1 ring-rose-500/20 dark:bg-rose-400/12 dark:ring-rose-400/25',
    pillClass: 'bg-rose-600/10 text-rose-700 dark:bg-rose-400/14 dark:text-rose-300',
    activeClass: 'border-rose-500/40 bg-rose-500/[0.08] text-rose-800 shadow-[0_6px_16px_rgba(214,69,97,0.12)] dark:border-rose-400/35 dark:bg-rose-400/12 dark:text-rose-200',
  },
  {
    id: 'busy',
    labelAr: 'مشغول',
    labelEn: 'Busy',
    color: '#4756b0',
    iconClass: 'text-[#1f2c56] dark:text-indigo-200',
    badgeClass: 'bg-[#1f2c56]/[0.08] ring-1 ring-[#1f2c56]/18 dark:bg-indigo-400/14 dark:ring-indigo-300/25',
    pillClass: 'bg-[#1f2c56]/10 text-[#1f2c56] dark:bg-indigo-400/16 dark:text-indigo-200',
    activeClass: 'border-[#1f2c56]/35 bg-[#1f2c56]/[0.08] text-[#141d3c] shadow-[0_6px_16px_rgba(31,44,86,0.14)] dark:border-indigo-300/35 dark:bg-indigo-400/14 dark:text-indigo-100',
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
  const meta = getPresenceStatusMeta(normalized);
  const sw = size <= 13 ? 1.85 : 1.6;

  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 pointer-events-none select-none ${meta.iconClass} ${className}`}
      aria-hidden="true"
    >
      {normalized === 'available' && (
        <>
          {/* Calm head with open welcoming expression */}
          <circle cx="12" cy="7.5" r="3.7" />
          <circle cx="10.8" cy="7.2" r="0.4" fill="currentColor" stroke="none" />
          <circle cx="13.2" cy="7.2" r="0.4" fill="currentColor" stroke="none" />
          <path d="M10.8 8.9a1.85 1.85 0 0 0 2.4 0" />
          {/* Graceful shoulders */}
          <path d="M8.3 19.5c.35-3 1.8-4.4 3.7-4.4s3.35 1.4 3.7 4.4" />
          {/* Open palms-up shrug gesture */}
          <path d="M8.4 16.3L5.6 17.2a1 1 0 0 1-1.2-.7l-.8-3.1a.9.9 0 0 1 .7-1.1l1.2-.2" />
          <path d="M15.6 16.3l2.8.9a1 1 0 0 0 1.2-.7l.8-3.1a.9.9 0 0 0-.7-1.1l-1.2-.2" />
        </>
      )}

      {normalized === 'away' && (
        <>
          {/* Tilted head sleeping peacefully */}
          <circle cx="10.6" cy="10.8" r="4.1" />
          <path d="M8.6 10.6a1.1 1.1 0 0 0 1.6 0M11.4 10.6a1.1 1.1 0 0 0 1.6 0" />
          <path d="M10.2 12.6h1" />
          {/* Cheek resting gently on hand */}
          <path d="M8.2 18.6l5.6-2a1.25 1.25 0 0 1 1.6.7 1.25 1.25 0 0 1-.7 1.6l-3.7 1.4" />
          {/* Tiny minimal floating z */}
          <path d="M17.2 5.2h3l-3 3.4h3" />
        </>
      )}

      {normalized === 'dnd' && (
        <>
          {/* Calm unbothered head */}
          <circle cx="12" cy="7.5" r="4" />
          {/* Flat closed/unamused eyes & straight mouth */}
          <path d="M10.3 7.2h1.2M12.5 7.2h1.2M10.8 9.2h2.4" />
          {/* Crisp horizontal "cut it out" hand blade slicing across the neck */}
          <path d="M4.5 15h11.5l-1.8-1.8M16 15l-1.8 1.8" />
          {/* Clean collar/shoulders below the cut line */}
          <path d="M7.5 19.5c1.2-1.2 7.8-1.2 9 0" opacity="0.6" />
        </>
      )}

      {normalized === 'busy' && (
        <>
          {/* Calm focused head glancing to the side */}
          <circle cx="10.2" cy="8.2" r="3.8" />
          <circle cx="10.6" cy="7.9" r="0.45" fill="currentColor" stroke="none" />
          <circle cx="12.5" cy="7.9" r="0.45" fill="currentColor" stroke="none" />
          <path d="M9.6 9.9h2" />
          {/* Clean shoulders */}
          <path d="M6.2 19.4c.5-2.8 2-4.1 4-4.1 1.9 0 3.2 1.1 3.7 3.5" />
          {/* Sleek raised index finger ("one second / busy") */}
          <path d="M17.6 13.8V7.8a1 1 0 0 1 2 0v6" />
          <path d="M16.5 15.1a1.3 1.3 0 0 1 1.3-1.3h1.5a1.3 1.3 0 0 1 1.3 1.3v1.6a2 2 0 0 1-2 2h-.1a2 2 0 0 1-2-2v-1.6z" />
        </>
      )}
    </svg>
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
              <PresenceStatusIcon status={option.id} size={18} />
            </span>
            <span className="truncate leading-[1.35]">{isRtl ? option.labelAr : option.labelEn}</span>
          </button>
        );
      })}
    </div>
  );
};
