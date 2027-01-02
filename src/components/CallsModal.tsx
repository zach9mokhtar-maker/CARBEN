import React, {useEffect, useRef, useState} from 'react';
import {
  Camera,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  PhoneOff,
  RefreshCw,
  VideoOff,
} from 'lucide-react';
import {Avatar} from './Avatar';
import {FluidCallsIcon, FluidVideoIcon} from './FluidIcons';
import type {TranslationKeys} from '../i18n';
import type {ActiveCallState, PublicUser} from '../types';

interface CallsModalProps {
  activeCall: ActiveCallState | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  t: TranslationKeys;
  onAccept: () => void;
  onReject: () => void;
  onEnd: () => void;
  onToggleAudio: () => void;
  onToggleVideo: () => void;
  onToggleScreenShare: () => void;
  onSwitchCamera: () => void;
  onOpenProfile: (user: PublicUser) => void;
}

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CallsModal: React.FC<CallsModalProps> = ({
  activeCall,
  localStream,
  remoteStream,
  audioEnabled,
  videoEnabled,
  screenSharing,
  t,
  onAccept,
  onReject,
  onEnd,
  onToggleAudio,
  onToggleVideo,
  onToggleScreenShare,
  onSwitchCamera,
  onOpenProfile,
}) => {
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream || null;
    }
  }, [localStream, activeCall?.phase]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream || null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream || null;
    }
  }, [remoteStream, activeCall?.phase]);

  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'active' || !activeCall.startedAt) {
      setElapsed(0);
      return;
    }
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - activeCall.startedAt!) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCall?.phase, activeCall?.startedAt]);

  if (!activeCall) return null;

  const isVideo = activeCall.callType === 'video';
  const showIncomingControls = activeCall.direction === 'incoming' && activeCall.phase === 'ringing';

  const statusText =
    activeCall.phase === 'ended'
      ? activeCall.endReason || t.callEnded
      : activeCall.phase === 'active'
        ? `${t.connected} · ${formatDuration(elapsed)}`
        : activeCall.phase === 'connecting'
          ? isVideo
            ? t.connectingVideo
            : t.connectingAudio
          : activeCall.direction === 'incoming'
            ? t.incomingCall
            : t.callsRinging;

  return (
    <div className="fixed inset-0 z-[70] corben-dark-canvas text-white flex flex-col justify-between">
      {/* Hidden audio element for reliable audio playback */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Remote video full-bleed background */}
      {isVideo && remoteStream && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      {/* Subtle gradient scrim for legibility */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#121933]/80 via-[#121933]/35 to-[#0e142b]/90 pointer-events-none" />

      {/* Top info */}
      <div className="relative z-10 flex flex-col items-center pt-16 sm:pt-20 px-6 text-center pt-safe">
        <div className="text-xs font-semibold tracking-wide text-slate-300/90 mb-5 flex items-center gap-2">
          {isVideo ? <FluidVideoIcon className="w-4 h-4" /> : <FluidCallsIcon className="w-4 h-4" />}
          <span>{isVideo ? t.videoCall : t.voiceCall}</span>
        </div>

        <div className={`${activeCall.phase === 'ringing' ? 'ring-4 ring-white/15' : ''} rounded-full p-1`}>
          <button type="button" onClick={() => onOpenProfile(activeCall.peer)} aria-label={`View ${activeCall.peer.displayName}'s profile`}><Avatar name={activeCall.peer.displayName} color={activeCall.peer.avatarColor} size={104} src={activeCall.peer.avatarUrl} /></button>
        </div>

        <h2 className="mt-5 text-2xl sm:text-3xl font-bold">{activeCall.peer.displayName}</h2>
        <p className="mt-2 text-sm text-slate-200 tabular-nums">{statusText}</p>
        {activeCall.error && (
          <p className="mt-3 text-xs text-amber-300 max-w-sm bg-black/35 px-4 py-2 rounded-2xl">{activeCall.error}</p>
        )}
      </div>

      {/* Local PiP Video */}
      {isVideo && localStream && (
        <div className="fixed top-6 end-5 z-20 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden shadow-2xl border border-white/25 bg-black/60">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover ${videoEnabled || screenSharing ? 'opacity-100' : 'opacity-0'}`}
          />
          {!videoEnabled && !screenSharing && (
            <div className="absolute inset-0 flex items-center justify-center text-white/60">
              <Camera className="w-6 h-6" />
            </div>
          )}
        </div>
      )}

      {/* Controls */}
      <div className="relative z-10 pb-10 pb-safe px-6 flex flex-col items-center gap-5">
        {showIncomingControls ? (
          <div className="flex items-center justify-center gap-10">
            <button
              onClick={onReject}
              className="flex flex-col items-center gap-2 text-xs font-semibold"
              aria-label={t.decline}
            >
              <span className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 flex items-center justify-center shadow-xl transition active:scale-95">
                <PhoneOff className="w-7 h-7" />
              </span>
              <span>{t.decline}</span>
            </button>

            <button
              onClick={onAccept}
              className="flex flex-col items-center gap-2 text-xs font-semibold"
              aria-label={t.accept}
            >
              <span className="w-16 h-16 rounded-full bg-[#35c759] hover:bg-emerald-500 flex items-center justify-center shadow-xl transition active:scale-95">
                {isVideo ? <FluidVideoIcon className="w-7 h-7" /> : <FluidCallsIcon className="w-7 h-7" />}
              </span>
              <span>{t.accept}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
            <button
              onClick={onToggleAudio}
              className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
                audioEnabled ? 'bg-white/15 hover:bg-white/25' : 'bg-white text-[#141d3c]'
              }`}
              title={audioEnabled ? t.mute : t.unmute}
              aria-label={audioEnabled ? t.mute : t.unmute}
            >
              {audioEnabled ? <Mic className="w-6 h-6" /> : <MicOff className="w-6 h-6" />}
            </button>

            {isVideo && (
              <>
                <button
                  onClick={onToggleVideo}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
                    videoEnabled ? 'bg-white/15 hover:bg-white/25' : 'bg-white text-[#141d3c]'
                  }`}
                  title={videoEnabled ? t.cameraOff : t.cameraOn}
                  aria-label={videoEnabled ? t.cameraOff : t.cameraOn}
                >
                  {videoEnabled ? <FluidVideoIcon className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
                </button>

                <button
                  onClick={onSwitchCamera}
                  className="w-14 h-14 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition active:scale-95"
                  title={t.switchCamera}
                  aria-label={t.switchCamera}
                >
                  <RefreshCw className="w-5 h-5" />
                </button>

                <button
                  onClick={onToggleScreenShare}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition active:scale-95 ${
                    screenSharing ? 'bg-[#35c759] text-white' : 'bg-white/15 hover:bg-white/25'
                  }`}
                  title={screenSharing ? t.stopScreenShare : t.screenShare}
                  aria-label={screenSharing ? t.stopScreenShare : t.screenShare}
                >
                  {screenSharing ? <MonitorOff className="w-6 h-6" /> : <Monitor className="w-6 h-6" />}
                </button>
              </>
            )}

            <button
              onClick={onEnd}
              className="w-16 h-16 rounded-full bg-rose-500 hover:bg-rose-600 flex items-center justify-center shadow-xl transition active:scale-95"
              title={t.endCall}
              aria-label={t.endCall}
            >
              <PhoneOff className="w-7 h-7" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
