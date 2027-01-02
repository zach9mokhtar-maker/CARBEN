import React from 'react';

interface FluidIconProps {
  active?: boolean;
  className?: string;
}

export const FluidContactsIcon: React.FC<FluidIconProps> = ({active = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle
      cx="12"
      cy="8.2"
      r="4.1"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.4 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4.6 19.3C5.3 15.6 8.3 13.8 12 13.8C15.7 13.8 18.7 15.6 19.4 19.3C19.6 20.1 19 20.8 18.1 20.8H5.9C5 20.8 4.4 20.1 4.6 19.3Z"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.4 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const FluidCallsIcon: React.FC<FluidIconProps> = ({active = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M6.4 4.2L8.9 4.5C9.6 4.6 10.2 5.1 10.4 5.8L11 8.1C11.2 8.7 11 9.4 10.5 9.9L9.1 11.2C10.2 13.3 11.9 15 14 16.1L15.3 14.7C15.8 14.2 16.5 14 17.1 14.2L19.4 14.8C20.1 15 20.6 15.6 20.7 16.3L21 18.8C21.1 19.8 20.3 20.7 19.2 20.7C11.2 20.7 4.5 14 4.5 6C4.5 4.9 5.4 4.1 6.4 4.2Z"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.3 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {active && (
      <path
        d="M14.5 5.2C16.8 5.5 18.7 7.4 19 9.7"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        opacity="0.78"
      />
    )}
  </svg>
);

export const FluidChatsIcon: React.FC<FluidIconProps> = ({active = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3.8C6.9 3.8 3.2 7.2 3.2 11.7C3.2 13.8 4.1 15.7 5.5 17.1C5.7 17.3 5.8 17.7 5.7 18L4.9 20.2C4.7 20.8 5.3 21.3 5.9 21L8.9 19.6C9.2 19.5 9.5 19.5 9.8 19.5C10.5 19.6 11.2 19.7 12 19.7C17.1 19.7 20.8 16.3 20.8 11.7C20.8 7.2 17.1 3.8 12 3.8Z"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.3 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {active ? (
      <>
        <circle cx="8.9" cy="11.8" r="1.15" fill="var(--corben-bubble-dot, #f5ebca)" />
        <circle cx="12.1" cy="11.8" r="1.15" fill="var(--corben-bubble-dot, #f5ebca)" opacity="0.82" />
        <circle cx="15.3" cy="11.8" r="1.15" fill="var(--corben-bubble-dot, #f5ebca)" opacity="0.58" />
      </>
    ) : (
      <>
        <path d="M8.8 11.8H15.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" opacity="0.7" />
      </>
    )}
  </svg>
);

export const FluidSettingsIcon: React.FC<FluidIconProps> = ({active = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M10.2 3.6C10.5 2.7 11.2 2.2 12 2.2C12.8 2.2 13.5 2.7 13.8 3.6L14.2 4.9C14.8 5.1 15.4 5.5 15.9 5.9L17.2 5.5C18.1 5.2 19 5.6 19.5 6.4C19.9 7.2 19.8 8.2 19.1 8.8L18.1 9.7C18.2 10.4 18.2 11.1 18.1 11.8L19.1 12.7C19.8 13.3 19.9 14.3 19.5 15.1C19 15.9 18.1 16.3 17.2 16L15.9 15.6C15.4 16 14.8 16.4 14.2 16.6L13.8 17.9C13.5 18.8 12.8 19.3 12 19.3C11.2 19.3 10.5 18.8 10.2 17.9L9.8 16.6C9.2 16.4 8.6 16 8.1 15.6L6.8 16C5.9 16.3 5 15.9 4.5 15.1C4.1 14.3 4.2 13.3 4.9 12.7L5.9 11.8C5.8 11.1 5.8 10.4 5.9 9.7L4.9 8.8C4.2 8.2 4.1 7.2 4.5 6.4C5 5.6 5.9 5.2 6.8 5.5L8.1 5.9C8.6 5.5 9.2 5.1 9.8 4.9L10.2 3.6Z"
      transform="translate(0 1.25)"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.3 : 1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle
      cx="12"
      cy="12"
      r="2.9"
      fill={active ? 'var(--corben-bubble-dot, #f5ebca)' : 'none'}
      stroke={active ? 'none' : 'currentColor'}
      strokeWidth="1.85"
    />
  </svg>
);

export const FluidSendIcon: React.FC<{className?: string; rtl?: boolean}> = ({className = 'h-[19px] w-[19px]', rtl = false}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`${className} ${rtl ? '-scale-x-100' : ''}`}
    aria-hidden="true"
  >
    <path
      d="M4.2 5.8C3.8 4.7 4.9 3.7 5.9 4.2L20.1 10.9C21.1 11.4 21.1 12.8 20.1 13.2L5.9 19.8C4.9 20.3 3.8 19.3 4.2 18.2L5.8 13.7C6 13.2 6.4 12.9 6.9 12.8L12.7 12L6.9 11.2C6.4 11.1 6 10.8 5.8 10.3L4.2 5.8Z"
      fill="currentColor"
    />
  </svg>
);

export const FluidVideoIcon: React.FC<FluidIconProps> = ({active = false, className = 'h-[20px] w-[20px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="3.2"
      y="6.2"
      width="12.6"
      height="11.6"
      rx="3.8"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.3 : 1.9}
    />
    <path
      d="M15.8 10.2L19.4 8.1C20.2 7.6 21.1 8.2 21.1 9.1V14.9C21.1 15.8 20.2 16.4 19.4 15.9L15.8 13.8"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.3 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const FluidMicIcon: React.FC<{className?: string}> = ({className = 'h-[20px] w-[20px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="8.8" y="3.5" width="6.4" height="10.6" rx="3.2" stroke="currentColor" strokeWidth="1.95" />
    <path
      d="M5.6 11.6C5.6 15.1 8.4 17.8 12 17.8C15.6 17.8 18.4 15.1 18.4 11.6"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
    />
    <path d="M12 17.8V20.8M9.2 20.8H14.8" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" />
  </svg>
);

export const FluidAdditionsIcon: React.FC<{className?: string}> = ({className = 'h-[20px] w-[20px]'}) => {
  const maskId = React.useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <mask id={maskId}>
          <rect x="0" y="0" width="24" height="24" fill="white" />
          <circle cx="18.6" cy="17.8" r="4.6" fill="black" />
        </mask>
      </defs>
      <g mask={`url(#${maskId})`}>
        {/* Secondary back user silhouette */}
        <circle cx="15.4" cy="7.4" r="2.7" fill="currentColor" opacity="0.5" />
        <path
          d="M14.3 12.2C16.9 12.2 19.1 13.7 19.6 16.2C19.7 16.7 19.3 17.2 18.8 17.2H15.8"
          fill="currentColor"
          opacity="0.4"
        />
        {/* Primary front user silhouette */}
        <circle cx="9.2" cy="7.8" r="3.4" fill="currentColor" />
        <path
          d="M2.8 18.5C3.4 14.9 6.1 13 9.2 13C12.3 13 15 14.9 15.6 18.5C15.7 19.2 15.2 19.8 14.5 19.8H3.9C3.2 19.8 2.7 19.2 2.8 18.5Z"
          fill="currentColor"
        />
      </g>
      {/* Crisp + badge */}
      <path
        d="M18.6 15.4V20.2M16.2 17.8H21"
        stroke="currentColor"
        strokeWidth="2.15"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const FluidRemoveFriendIcon: React.FC<{className?: string}> = ({className = 'h-[19px] w-[19px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle
      cx="9.5"
      cy="8.3"
      r="3.7"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M3.2 18.8C3.8 15.4 6.3 13.7 9.5 13.7C12.7 13.7 15.2 15.4 15.8 18.8C15.9 19.6 15.3 20.2 14.5 20.2H4.5C3.7 20.2 3.1 19.6 3.2 18.8Z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M16.4 12.2H21"
      stroke="currentColor"
      strokeWidth="2.05"
      strokeLinecap="round"
    />
  </svg>
);
