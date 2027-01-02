import React from 'react';
import type {PresenceStatus} from '../types';

export interface PresenceStatusMeta {
  id: PresenceStatus;
  labelAr: string;
  labelEn: string;
  color: string;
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
    badgeClass: 'bg-emerald-500/12 text-emerald-700 ring-1 ring-emerald-500/20 dark:bg-emerald-400/14 dark:text-emerald-300 dark:ring-emerald-400/25',
    pillClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/14 dark:text-emerald-300',
    activeClass: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 shadow-[0_6px_16px_rgba(16,185,129,0.14)] dark:border-emerald-400/35 dark:bg-emerald-400/12 dark:text-emerald-200',
  },
  {
    id: 'away',
    labelAr: 'بعيد',
    labelEn: 'Away',
    color: '#d99b38',
    badgeClass: 'bg-amber-500/12 text-amber-700 ring-1 ring-amber-500/22 dark:bg-amber-300/14 dark:text-amber-200 dark:ring-amber-300/25',
    pillClass: 'bg-amber-500/12 text-amber-700 dark:bg-amber-300/14 dark:text-amber-200',
    activeClass: 'border-amber-500/40 bg-amber-500/10 text-amber-800 shadow-[0_6px_16px_rgba(217,155,56,0.14)] dark:border-amber-300/35 dark:bg-amber-300/12 dark:text-amber-100',
  },
  {
    id: 'dnd',
    labelAr: 'لا تزعج',
    labelEn: 'Do not disturb',
    color: '#c94c63',
    badgeClass: 'bg-rose-600/11 text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-400/14 dark:text-rose-300 dark:ring-rose-400/24',
    pillClass: 'bg-rose-600/11 text-rose-700 dark:bg-rose-400/14 dark:text-rose-300',
    activeClass: 'border-rose-600/40 bg-rose-600/10 text-rose-800 shadow-[0_6px_16px_rgba(201,76,99,0.14)] dark:border-rose-400/35 dark:bg-rose-400/12 dark:text-rose-200',
  },
  {
    id: 'busy',
    labelAr: 'مشغول',
    labelEn: 'Busy',
    color: '#4f5fb8',
    badgeClass: 'bg-[#1f2c56]/10 text-[#1f2c56] ring-1 ring-[#1f2c56]/18 dark:bg-indigo-400/16 dark:text-indigo-200 dark:ring-indigo-300/25',
    pillClass: 'bg-[#1f2c56]/10 text-[#1f2c56] dark:bg-indigo-400/16 dark:text-indigo-200',
    activeClass: 'border-[#1f2c56]/35 bg-[#1f2c56]/[0.08] text-[#141d3c] shadow-[0_6px_16px_rgba(31,44,86,0.16)] dark:border-indigo-300/40 dark:bg-indigo-400/15 dark:text-indigo-100',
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
  const sw = size <= 13 ? 1.85 : 1.5;
  const micro = size <= 13;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      {/* 1. Available: Open palms up / shrug "I'm here" gesture */}
      {normalized === 'available' && (
        <>
          <circle cx="12" cy="7" r="3.2" />
          {!micro && (
            <>
              <circle cx="10.9" cy="6.6" r="0.35" fill="currentColor" stroke="none" />
              <circle cx="13.1" cy="6.6" r="0.35" fill="currentColor" stroke="none" />
              <path d="M11 8.2C11.4 8.55 12.6 8.55 13 8.2" strokeWidth="1.2" />
            </>
          )}
          {/* Shoulders / torso */}
          <path d="M8.1 19.2V14.7C8.1 13.1 9.7 12.1 12 12.1C14.3 12.1 15.9 13.1 15.9 14.7V19.2" />
          {/* Left bent elbow + open palm up */}
          <path d="M8.1 15.2L6.2 17.6C5.6 18.2 4.7 17.9 4.5 17.1L3.7 13.8" />
          <path d="M2.2 12.8L3.7 13.8C4.4 13.3 4.8 12.3 4.9 11.2" />
          {/* Right bent elbow + open palm up */}
          <path d="M15.9 15.2L17.8 17.6C18.4 18.2 19.3 17.9 19.5 17.1L20.3 13.8" />
          <path d="M21.8 12.8L20.3 13.8C19.6 13.3 19.2 12.3 19.1 11.2" />
        </>
      )}

      {/* 2. Away: Sleeping tilted head resting cheek-on-hand gesture */}
      {normalized === 'away' && (
        <>
          <g transform="rotate(-14 11 10.5)">
            <circle cx="11" cy="9.6" r="4.1" />
            {/* Peaceful closed sleeping eyes */}
            <path d="M8.9 9.4C9.2 9.95 9.9 9.95 10.2 9.4" strokeWidth={micro ? 1.5 : 1.25} />
            <path d="M11.8 9.4C12.1 9.95 12.8 9.95 13.1 9.4" strokeWidth={micro ? 1.5 : 1.25} />
            {!micro && <path d="M10.4 11.4H11.5" strokeWidth="1.2" />}
          </g>
          {/* Folded hands gently cradling cheek */}
          <path d="M12.2 15.2L15.6 13.5C16.5 13.1 17.5 13.6 17.8 14.5C18.1 15.3 17.6 16.3 16.7 16.7L12.6 18.5C11.4 19 10 18.6 9.3 17.6L8.2 16.2" />
          <path d="M14.3 17.8L16.8 19.4C17.5 19.8 18.4 19.6 18.8 18.9C19.2 18.2 19 17.3 18.3 16.9L17.2 16.3" />
          {/* Tiny floating Z */}
          <path d="M17.2 4.3H20.1L17.2 7.5H20.1" strokeWidth={micro ? 1.5 : 1.3} />
        </>
      )}

      {/* 3. Do Not Disturb: Flat hand slicing horizontally across neck/chin ("cut it out") */}
      {normalized === 'dnd' && (
        <>
          <circle cx="12" cy="7.2" r="3.4" />
          {!micro && (
            <>
              <circle cx="10.8" cy="6.8" r="0.35" fill="currentColor" stroke="none" />
              <circle cx="13.2" cy="6.8" r="0.35" fill="currentColor" stroke="none" />
              <path d="M10.8 8.6H13.2" strokeWidth="1.25" />
            </>
          )}
          {/* Subtle flat slicing hand sweeping horizontally across neck */}
          <path d="M4.2 13.2H16.2C17.1 13.2 17.6 13.7 17.6 14.4C17.6 15.1 17.1 15.6 16.2 15.6H11.6L10.8 16.8C10.4 17.3 9.7 17.2 9.4 16.7L8.8 15.6H4.2" />
          {/* Crisp motion dash to signal slicing/stop */}
          <path d="M19.4 14.4H21" />
          {/* Subtle shoulders below */}
          <path d="M7.6 19.6C8.1 17.9 9.8 17.2 12 17.2C14.2 17.2 15.9 17.9 16.4 19.6" />
        </>
      )}

      {/* 4. Busy: Focused side-glance + raised index finger ("hold on") */}
      {normalized === 'busy' && (
        <>
          <circle cx="10.3" cy="7.8" r="3.5" />
          {/* Focused eyes glanced toward the right / raised finger */}
          <circle cx={micro ? '11.2' : '10.6'} cy="7.4" r={micro ? '0.6' : '0.45'} fill="currentColor" stroke="none" />
          <circle cx={micro ? '12.6' : '12.3'} cy="7.4" r={micro ? '0.6' : '0.45'} fill="currentColor" stroke="none" />
          {!micro && <path d="M9.6 9.3H11.6" strokeWidth="1.25" />}
          {/* Torso leaning calmly */}
          <path d="M5.8 19.6C6.2 16.3 7.9 14.4 10.3 14.4C12.3 14.4 13.7 15.5 14.3 17.4" />
          {/* Raised index finger up + compact curled fist */}
          <path d="M17.2 14.2V7.2C17.2 6.4 18.6 6.4 18.6 7.2V14.2" />
          <path d="M16.1 15.4C16.1 14.6 16.7 14 17.5 14H19C19.8 14 20.4 14.6 20.4 15.4V16.6C20.4 18.1 19.3 19.2 17.9 19.2C16.8 19.2 16.1 18.4 16.1 17.3V15.4Z" />
          <path d="M18.6 15.6H20.2" strokeWidth={micro ? 1.4 : 1.15} />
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
    <circle cx="10" cy="10" r="6.4" stroke="#94a3b8" strokeWidth="3" />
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
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-[1.35] ${
        muted
          ? 'bg-black/[0.045] text-[#52607f] dark:bg-white/[0.06] dark:text-slate-300/85'
          : meta.pillClass
      } ${className}`}
    >
      <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full">
        <PresenceStatusIcon status={meta.id} size={15} />
      </span>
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
                : 'flex-row items-center gap-2.5 rounded-[18px] px-3 py-2 text-[12.5px]'
            } border font-semibold transition-all duration-200 disabled:opacity-50 ${
              selected
                ? option.activeClass
                : 'border-black/[0.06] bg-white/60 text-[#52607f] hover:bg-white dark:border-white/[0.08] dark:bg-white/[0.045] dark:text-slate-300 dark:hover:bg-white/[0.09]'
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${option.badgeClass}`}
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
