import React from 'react';
import {Users} from 'lucide-react';

interface AvatarProps {
  name: string;
  color?: string;
  size?: number;
  online?: boolean;
  isGroup?: boolean;
  src?: string;
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color = '#a79df0',
  size = 46,
  online = false,
  isGroup = false,
  src,
  className = '',
}) => {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <div
      className={`relative shrink-0 rounded-full flex items-center justify-center font-bold text-white shadow-inner select-none ${className}`}
      style={{width: size, height: size, backgroundColor: color, fontSize: Math.max(14, Math.round(size * 0.42))}}
    >
      {isGroup ? <Users style={{width: size * 0.46, height: size * 0.46}} strokeWidth={2} /> : src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" /> : <span>{initial}</span>}
      {online && !isGroup && (
        <span
          aria-label="Online"
          className="absolute bottom-0 end-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#151c38]"
        />
      )}
    </div>
  );
};
