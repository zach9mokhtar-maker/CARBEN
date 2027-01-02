import React from 'react';
import {Users} from 'lucide-react';
import type {PresenceStatus} from '../types';
import {PresenceStatusIcon, normalizePresenceStatus} from './PresenceStatus';

interface AvatarProps {
  name: string;
  color?: string;
  size?: number;
  online?: boolean;
  isGroup?: boolean;
  src?: string;
  className?: string;
  presenceStatus?: PresenceStatus;
  showOfflineDot?: boolean;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color = '#a79df0',
  size = 46,
  online = false,
  isGroup = false,
  src,
  className = '',
  presenceStatus = 'available',
  showOfflineDot = false,
}) => {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const normalizedStatus = normalizePresenceStatus(presenceStatus);
  const hasCustomOnlineStatus = online && normalizedStatus !== 'available';
  const dotSize = size >= 90 ? 14 : size >= 58 ? 11 : 10;
  const badgeSize = size >= 90 ? 20 : size >= 58 ? 16 : 14;
  const iconSize = size >= 90 ? 14 : size >= 58 ? 11 : 9;
  return (
    <div
      className={`relative shrink-0 rounded-full flex items-center justify-center font-bold text-white shadow-inner select-none ${className}`}
      style={{width: size, height: size, backgroundColor: color, fontSize: Math.max(14, Math.round(size * 0.42))}}
    >
      {isGroup ? <Users style={{width: size * 0.46, height: size * 0.46}} strokeWidth={2} /> : src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" /> : <span>{initial}</span>}
      {!isGroup && (online || showOfflineDot) && (
        hasCustomOnlineStatus ? (
          <span
            aria-label="Online"
            className="absolute -bottom-0.5 -end-0.5 flex items-center justify-center rounded-full bg-white shadow-xs ring-[2px] ring-[#edf0f6] dark:bg-[#1a2444] dark:ring-[#151c38]"
            style={{width: badgeSize, height: badgeSize}}
          >
            <PresenceStatusIcon status={normalizedStatus} size={iconSize} />
          </span>
        ) : (
          <span
            aria-label={online ? 'Online' : 'Offline'}
            className={`absolute bottom-0 end-0 rounded-full ring-[2px] ring-[#edf0f6] dark:ring-[#151c38] ${
              online
                ? 'bg-[#22c55e] shadow-[0_0_0_1px_rgba(34,197,94,0.18)]'
                : 'bg-[#edf0f6] dark:bg-[#151c38] border-[2px] border-slate-400/90 dark:border-slate-500'
            }`}
            style={{width: dotSize, height: dotSize}}
          />
        )
      )}
    </div>
  );
};
