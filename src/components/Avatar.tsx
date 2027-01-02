import React from 'react';
import {Users} from 'lucide-react';
import type {PresenceStatus} from '../types';
import {OfflinePresenceIcon, PresenceStatusIcon} from './PresenceStatus';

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
  const badgeSize = size >= 90 ? 28 : size >= 58 ? 22 : 18;
  const offlineIconSize = size >= 90 ? 12 : size >= 58 ? 11 : 10;
  return (
    <div
      className={`relative shrink-0 rounded-full flex items-center justify-center font-bold text-white shadow-inner select-none ${className}`}
      style={{width: size, height: size, backgroundColor: color, fontSize: Math.max(14, Math.round(size * 0.42))}}
    >
      {isGroup ? <Users style={{width: size * 0.46, height: size * 0.46}} strokeWidth={2} /> : src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" /> : <span>{initial}</span>}
      {!isGroup && (online || showOfflineDot) && (
        <span
          aria-label={online ? 'Online' : 'Offline'}
          className={`absolute -bottom-0.5 -end-0.5 flex items-center justify-center overflow-hidden rounded-full border-[1.5px] border-[#edf0f6] shadow-xs dark:border-[#151c38] ${
            online ? '' : 'bg-[#edf0f6] dark:bg-[#151c38]'
          }`}
          style={{width: badgeSize, height: badgeSize}}
        >
          {online ? (
            <PresenceStatusIcon status={presenceStatus} size={badgeSize - 2} className="ring-0" />
          ) : (
            <OfflinePresenceIcon size={offlineIconSize} />
          )}
        </span>
      )}
    </div>
  );
};
