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

export const FluidCopyIcon: React.FC<{className?: string}> = ({className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="8.2"
      y="8.2"
      width="11.6"
      height="11.6"
      rx="3.4"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.6 8.2V7.2C15.6 5.54 14.26 4.2 12.6 4.2H7.2C5.54 4.2 4.2 5.54 4.2 7.2V12.6C4.2 14.26 5.54 15.6 7.2 15.6H8.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const FluidShareIcon: React.FC<{className?: string}> = ({className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.6 13.6V16.8C4.6 18.79 6.21 20.4 8.2 20.4H15.8C17.79 20.4 19.4 18.79 19.4 16.8V13.6"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12 14.2V4.4"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M8.1 8.1L11.29 4.91C11.68 4.52 12.32 4.52 12.71 4.91L15.9 8.1"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const FluidTrashIcon: React.FC<{className?: string}> = ({className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.8 7.2H19.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M9.1 7.2V5.8C9.1 4.7 10 3.8 11.1 3.8H12.9C14 3.8 14.9 4.7 14.9 5.8V7.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6.4 7.2L7.25 17.55C7.39 19.25 8.81 20.55 10.52 20.55H13.48C15.19 20.55 16.61 19.25 16.75 17.55L17.6 7.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M10.4 11.2V16.2M13.6 11.2V16.2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      opacity="0.8"
    />
  </svg>
);

export const FluidTrashAllIcon: React.FC<{className?: string}> = ({className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.8 7.2H19.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M9.1 7.2V5.8C9.1 4.7 10 3.8 11.1 3.8H12.9C14 3.8 14.9 4.7 14.9 5.8V7.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M6.4 7.2L7.25 17.55C7.39 19.25 8.81 20.55 10.52 20.55H13.48C15.19 20.55 16.61 19.25 16.75 17.55L17.6 7.2"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9.8 11.6L14.2 16M14.2 11.6L9.8 16"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
    />
  </svg>
);

export const FluidSelectAllIcon: React.FC<{active?: boolean; className?: string}> = ({active = false, className = 'h-[17px] w-[17px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <circle
      cx="12"
      cy="12"
      r="8.4"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.4 : 1.9}
    />
    <path
      d="M8.6 12.2L10.9 14.5L15.6 9.6"
      stroke={active ? 'var(--corben-bubble-dot, #f5ebca)' : 'currentColor'}
      strokeWidth="2.05"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const FluidReplyIcon: React.FC<{className?: string; rtl?: boolean}> = ({className = 'h-[19px] w-[19px]', rtl = false}) => (
  <svg viewBox="0 0 24 24" fill="none" className={`${className} ${rtl ? '-scale-x-100' : ''}`} aria-hidden="true">
    <path
      d="M9.4 6.2L4.9 10.7C4.5 11.1 4.5 11.7 4.9 12.1L9.4 16.6"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M5.2 11.4H13.2C16.8 11.4 19.4 13.9 19.4 17.6V18.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const FluidPasteIcon: React.FC<{className?: string}> = ({className = 'h-[19px] w-[19px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect
      x="8.8"
      y="3.6"
      width="6.4"
      height="3.4"
      rx="1.7"
      stroke="currentColor"
      strokeWidth="1.85"
    />
    <path
      d="M8.8 5.3H7.4C5.85 5.3 4.6 6.55 4.6 8.1V17.4C4.6 19.17 6.03 20.6 7.8 20.6H16.2C17.97 20.6 19.4 19.17 19.4 17.4V8.1C19.4 6.55 18.15 5.3 16.6 5.3H15.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M8.8 12.2H15.2M8.8 15.8H13.2"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      opacity="0.75"
    />
  </svg>
);

export const FluidEditIcon: React.FC<{className?: string}> = ({className = 'h-[19px] w-[19px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M14.3 5.2L18.8 9.7L9.8 18.7C9.4 19.1 8.88 19.35 8.32 19.42L4.9 19.8C4.48 19.85 4.15 19.52 4.2 19.1L4.58 15.68C4.65 15.12 4.9 14.6 5.3 14.2L14.3 5.2Z"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12.6 6.9L17.1 11.4"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      opacity="0.8"
    />
  </svg>
);

export const FluidPinIcon: React.FC<{active?: boolean; className?: string}> = ({active = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M9.4 4.2H14.6C15.4 4.2 15.9 4.9 15.7 5.6L14.9 8.6C14.8 9 14.9 9.5 15.2 9.8L17.2 11.8C17.8 12.4 17.4 13.5 16.5 13.5H7.5C6.6 13.5 6.2 12.4 6.8 11.8L8.8 9.8C9.1 9.5 9.2 9 9.1 8.6L8.3 5.6C8.1 4.9 8.6 4.2 9.4 4.2Z"
      fill={active ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={active ? 1.5 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12 13.5V20.4"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
    />
  </svg>
);

export const FluidMuteIcon: React.FC<{muted?: boolean; className?: string}> = ({muted = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 3.8C8.6 3.8 6.4 6.3 6.4 9.6V13.2L4.9 15.7C4.5 16.4 5 17.3 5.8 17.3H18.2C19 17.3 19.5 16.4 19.1 15.7L17.6 13.2V9.6C17.6 6.3 15.4 3.8 12 3.8Z"
      fill={muted ? 'currentColor' : 'none'}
      fillOpacity={muted ? 0.14 : 0}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9.8 19.1C10.3 20 11.1 20.5 12 20.5C12.9 20.5 13.7 20 14.2 19.1"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    {muted && (
      <path
        d="M4.2 4.2L19.8 19.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
  </svg>
);

export const FluidReadIcon: React.FC<{unread?: boolean; className?: string}> = ({unread = false, className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    {unread ? (
      <>
        <path
          d="M12 4.2C7.1 4.2 3.5 7.4 3.5 11.8C3.5 13.7 4.3 15.5 5.6 16.9L4.8 19.7C4.6 20.3 5.2 20.8 5.8 20.5L8.6 19.2C9.7 19.5 10.8 19.7 12 19.7C16.9 19.7 20.5 16.4 20.5 11.8C20.5 7.4 16.9 4.2 12 4.2Z"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="17.8" cy="6.2" r="3" fill="currentColor" />
      </>
    ) : (
      <>
        <path
          d="M3.8 12.6L7.6 16.4L14.8 8.4"
          stroke="currentColor"
          strokeWidth="1.95"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M10.4 16.4L12.1 14.5M14.2 12.2L19.8 8.4"
          stroke="currentColor"
          strokeWidth="1.95"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.72"
        />
      </>
    )}
  </svg>
);

export const FluidTrashOtherIcon: React.FC<{className?: string}> = ({className = 'h-[21px] w-[21px]'}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M4.2 7.2H15.8"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
    <path
      d="M7.6 7.2V5.8C7.6 4.7 8.4 3.9 9.4 3.9H10.6C11.6 3.9 12.4 4.7 12.4 5.8V7.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M5.4 7.2L6.15 17.5C6.28 19.15 7.6 20.4 9.25 20.4H11.2"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle
      cx="16.8"
      cy="12.6"
      r="2.4"
      stroke="currentColor"
      strokeWidth="1.8"
    />
    <path
      d="M13.2 19.8C13.6 17.6 15 16.5 16.8 16.5C18.6 16.5 20 17.6 20.4 19.8"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);
