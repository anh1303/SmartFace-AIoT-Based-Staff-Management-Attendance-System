import React, { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import {
  Video,
  VideoOff,
  Maximize2,
  RefreshCw,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';
import { apiFetch } from '../../../../api/client';
import { config } from '../../../../config';
import { useAuth } from '@/features/auth';
import { useDeviceSettings } from '../../../devices';

interface WebRTCPlayerProps {
  streamUrl?: string; // e.g. http://10.52.138.36:8889/pi4_cam/whep
  deviceId?: string;
  deviceName?: string;
  currentMode?: 'CHECK_IN' | 'CHECK_OUT' | 'AUTO' | 'OFF' | null;
  onModeChange?: (newMode: 'CHECK_IN' | 'CHECK_OUT' | 'AUTO' | 'OFF') => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info' | 'warning', title?: string) => void;
}

export function resolveDefaultWhepUrl(params?: {
  configuredUrl?: string;
  protocol?: string;
  hostname?: string;
}): string {
  const configured = (params?.configuredUrl ?? import.meta.env.VITE_MEDIAMTX_WHEP_URL ?? '').trim();
  if (configured) return configured;

  const protocol = params?.protocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'http:');
  if (protocol === 'https:') {
    // Never fall back to insecure http://:8889 on HTTPS pages (blocked by browser Mixed Content).
    return '/camera/pi4_cam/whep';
  }

  const hostname = params?.hostname ?? (typeof window !== 'undefined' && window.location.hostname ? window.location.hostname : 'localhost');
  return `http://${hostname}:8889/pi4_cam/whep`;
}

export const WebRTCPlayer: React.FC<WebRTCPlayerProps> = (props) => {
  const { role } = useAuth();
  if (role !== 'admin' || !config.iotHardwareEnabled) return null;
  return <AdminWebRTCPlayer {...props}/>;
};

const AdminWebRTCPlayer: React.FC<WebRTCPlayerProps> = ({
  streamUrl = resolveDefaultWhepUrl(),
  deviceId = 'PI4_FRONT_GATE',
  deviceName = 'Cổng Chính — Raspberry Pi 4 Edge',
  currentMode = null,
  onModeChange,
  showToast,
}) => {
  const { settings, toggleStream } = useDeviceSettings(deviceId);
  const hlsUrl = import.meta.env.VITE_MEDIAMTX_HLS_URL?.trim();
  const hlsCleanup = useRef<(() => void) | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sessionUrlRef = useRef<string | null>(null);
  const connectionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const retryTimerRef = useRef<NodeJS.Timeout | null>(null);
  const retryCountRef = useRef<number>(0);
  const streamEnabledRef = useRef<boolean>(settings.streamEnabled);

  useEffect(() => {
    streamEnabledRef.current = settings.streamEnabled;
  }, [settings.streamEnabled]);

  const [iceState, setIceState] = useState<RTCIceConnectionState>('new');
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Không mặc định Pi luôn là CHECK_IN; khởi tạo theo prop hoặc null (TẮT / CHỜ CẢM BIẾN)
  const [activeMode, setActiveMode] = useState<'CHECK_IN' | 'CHECK_OUT' | 'AUTO' | 'OFF' | null>(currentMode || null);
  const [isSwitchingMode, setIsSwitchingMode] = useState(false);

  const isLive = iceState === 'connected' || iceState === 'completed';

  // Đọc lại chế độ thực tế của thiết bị từ Backend
  const fetchDeviceRealMode = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/devices/${deviceId}/mode`);
      if (res.success && res.data?.mode) {
        const m = res.data.mode === 'CHECK_IN' || res.data.mode === 'CHECK_OUT' || res.data.mode === 'AUTO' ? res.data.mode : 'OFF';
        setActiveMode(m);
        onModeChange?.(m);
      } else {
        setActiveMode('OFF');
      }
    } catch {
      setActiveMode(null);
    }
  }, [deviceId, onModeChange]);

  // Khi prop currentMode thay đổi từ bên ngoài
  useEffect(() => {
    if (currentMode !== undefined) {
      setActiveMode(currentMode);
    }
  }, [currentMode]);

  // Lắng nghe sự kiện đổi chế độ và reconnect từ Socket.IO
  useEffect(() => {
    if (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === 'true') return;
    const socketBase = import.meta.env.VITE_SOCKET_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
    const socket = io(`${socketBase}/attendance`, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });

    socket.on('connect', () => {
      // Khi vừa kết nối hoặc reconnect: đọc lại mode thực tế từ Pi
      fetchDeviceRealMode();
    });
    socket.on('device-mode-changed', (data: any) => {
      if (data && (data.deviceId === deviceId || data.deviceId === 'PI4_FRONT_GATE')) {
        if (data.mode === 'CHECK_IN' || data.mode === 'CHECK_OUT' || data.mode === 'AUTO') {
          setActiveMode(data.mode);
          onModeChange?.(data.mode);
        } else if (data.mode === 'OFF' || data.confirmed === false) {
          setActiveMode('OFF');
          onModeChange?.('OFF');
        }
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [deviceId, fetchDeviceRealMode, onModeChange, showToast]);

  const stopConnection = useCallback(() => {
    hlsCleanup.current?.();
    hlsCleanup.current = null;

    // 0. Hủy timer auto-retry
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    // 1. Hủy request in-flight nếu đang kết nối
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    // 2. Xóa timeout kết nối
    if (connectionTimeoutRef.current) {
      clearTimeout(connectionTimeoutRef.current);
      connectionTimeoutRef.current = null;
    }

    // 3. Giải phóng phiên WHEP trên MediaMTX Server qua HTTP DELETE nếu có URL session
    if (sessionUrlRef.current) {
      const urlToDelete = sessionUrlRef.current;
      sessionUrlRef.current = null;
      fetch(urlToDelete, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setIceState('closed');
    setIsConnecting(false);
  }, []);

  const startConnection = useCallback(async () => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    stopConnection();
    setIsConnecting(true);
    setErrorMsg(null);
    setIceState('new');

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    if (hlsUrl) {
      const video = videoRef.current;
      if (!video) {
        setIsConnecting(false);
        return;
      }
      const fail = (message: string) => {
        if (abortController.signal.aborted) return;
        stopConnection();
        setIceState('failed');
        setErrorMsg(message);
      };
      const onPlaying = () => {
        if (connectionTimeoutRef.current) clearTimeout(connectionTimeoutRef.current);
        connectionTimeoutRef.current = null;
        setIceState('connected');
        setIsConnecting(false);
      };
      const onError = () => fail('Không thể phát luồng HLS từ MediaMTX.');
      let destroyPlayer: (() => void) | undefined;
      video.addEventListener('playing', onPlaying);
      video.addEventListener('error', onError);
      hlsCleanup.current = () => {
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('error', onError);
        destroyPlayer?.();
        video.removeAttribute('src');
        video.load();
      };
      connectionTimeoutRef.current = setTimeout(
        () => fail('MediaMTX chưa cung cấp khung hình HLS. Kiểm tra luồng pi4_cam.'),
        25000,
      );

      try {
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = hlsUrl;
          void video.play().catch(onError);
        } else {
          const { default: Hls } = await import('hls.js');
          if (abortController.signal.aborted) return;
          if (!Hls.isSupported()) {
            fail('Trình duyệt này không hỗ trợ phát HLS.');
            return;
          }
          const player = new Hls({ enableWorker: false });
          destroyPlayer = () => player.destroy();
          player.on(Hls.Events.ERROR, (_event, detail) => {
            if (detail.fatal) fail('Lỗi HLS: ' + detail.details);
          });
          player.on(Hls.Events.MANIFEST_PARSED, () => {
            void video.play().catch(onError);
          });
          player.loadSource(hlsUrl);
          player.attachMedia(video);
        }
      } catch {
        onError();
      }
      return;
    }

    // Timeout thiết lập kết nối WebRTC (12 giây)
    connectionTimeoutRef.current = setTimeout(() => {
      const state = pcRef.current?.iceConnectionState;
      if (state !== 'connected' && state !== 'completed') {
        setErrorMsg('Quá thời gian kết nối tới luồng WebRTC (Connection Timeout).');
        stopConnection();
      }
    }, 12000);

    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      pcRef.current = pc;

      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });

      pc.ontrack = (event) => {
        if (videoRef.current && event.streams[0]) {
          videoRef.current.srcObject = event.streams[0];
          videoRef.current.play().catch(() => {});
          setIsConnecting(false);
        }
      };

      pc.oniceconnectionstatechange = () => {
        setIceState(pc.iceConnectionState);
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          retryCountRef.current = 0;
          setIsConnecting(false);
          setErrorMsg(null);
          if (connectionTimeoutRef.current) {
            clearTimeout(connectionTimeoutRef.current);
            connectionTimeoutRef.current = null;
          }
        } else if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
          setErrorMsg('Mất kết nối luồng WebRTC từ camera Edge.');
          setIsConnecting(false);
        }
      };

      // Tạo Offer SDP
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // Thu thập ICE Candidate nhanh (tối đa 300ms là đủ cho LAN/Host candidate)
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === 'complete') {
          resolve();
        } else {
          let resolved = false;
          const done = () => {
            if (!resolved) {
              resolved = true;
              pc.removeEventListener('icegatheringstatechange', checkIce);
              resolve();
            }
          };
          const checkIce = () => {
            if (pc.iceGatheringState === 'complete') {
              done();
            }
          };
          pc.addEventListener('icegatheringstatechange', checkIce);
          setTimeout(done, 300); // 300ms thay vì chờ 1500ms
        }
      });

      if (abortController.signal.aborted) return;

      const sdpToSend = pc.localDescription?.sdp || offer.sdp;
      const res = await fetch(streamUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
        },
        body: sdpToSend,
        signal: abortController.signal,
      });

      if (!res.ok) {
        throw new Error(`MediaMTX WHEP phản hồi mã ${res.status} (${res.statusText})`);
      }

      // Lưu lại Location Header để giải phóng phiên (WHEP RFC session termination)
      const locationHeader = res.headers.get('Location');
      if (locationHeader) {
        const endpoint = new URL(streamUrl, window.location.href);
        sessionUrlRef.current = new URL(locationHeader, endpoint).toString();
      }

      const answerSdp = await res.text();
      if (abortController.signal.aborted) return;

      await pc.setRemoteDescription({
        type: 'answer',
        sdp: answerSdp,
      });
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      stopConnection();
      setErrorMsg(err.message || 'Không thể kết nối luồng WebRTC');
      setIsConnecting(false);
      setIceState('failed');

      // Tự động thử lại nếu camera đang bật (cho phép Pi mở camera & đẩy RTSP tới MediaMTX)
      if (streamEnabledRef.current && retryCountRef.current < 10) {
        retryCountRef.current += 1;
        retryTimerRef.current = setTimeout(() => {
          startConnection();
        }, 1200);
      }
    }
  }, [hlsUrl, streamUrl, stopConnection]);

  useEffect(() => {
    if (settings.streamEnabled) {
      startConnection();
    } else {
      stopConnection();
    }
    return () => {
      stopConnection();
    };
  }, [settings.streamEnabled, startConnection, stopConnection]);

  const handleToggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Nhấn vào nút đang bật sẽ tắt cả 2 nút ('OFF'); nhấn vào nút đang tắt sẽ bật chế độ đó
  const handleSwitchMode = async (clickedMode: 'CHECK_IN' | 'CHECK_OUT') => {
    if (isSwitchingMode) return;
    const nextMode: 'CHECK_IN' | 'CHECK_OUT' | 'OFF' = activeMode === clickedMode ? 'OFF' : clickedMode;
    setIsSwitchingMode(true);
    try {
      const res = await apiFetch(`/api/devices/${deviceId}/mode`, {
        method: 'PATCH',
        body: JSON.stringify({ mode: nextMode }),
      });
      if (res.success && res.data?.confirmed && res.data?.mode === nextMode) {
        setActiveMode(nextMode);
        onModeChange?.(nextMode);
        showToast?.(
          nextMode === 'CHECK_IN'
            ? 'Đã bật chế độ: Check-in (Vào ca)'
            : nextMode === 'CHECK_OUT'
            ? 'Đã bật chế độ: Check-out (Tan ca)'
            : 'Đã tắt chế độ điểm danh (Chờ cảm biến siêu âm)',
          'success',
          "Chuyển chế độ thiết bị thành công");
      } else {
        showToast?.(
          res.message || 'Lệnh đã gửi nhưng Raspberry Pi chưa phản hồi xác nhận (ACK). Vui lòng kiểm tra thiết bị.',
          'warning',
          "Chưa xác nhận được chế độ thiết bị");
      }
    } catch (err: any) {
      showToast?.(`Lỗi chuyển chế độ: ${err.message}`, 'error', "Chưa xác nhận được chế độ thiết bị");
    } finally {
      setIsSwitchingMode(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex flex-col h-[500px] lg:h-[560px] min-h-0 overflow-hidden rounded-2xl bg-slate-900 border border-slate-700/60 shadow-xl fullscreen:h-screen"
    >
      {/* Top Header Bar */}
      <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
        <div className="flex items-center gap-2.5">
          <span className="flex h-3 w-3 relative">
            {!settings.streamEnabled ? (
              <span className="relative inline-flex rounded-full h-3 w-3 bg-purple-500/70" />
            ) : isLive ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </>
            ) : (
              <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
            )}
          </span>
          <span className="text-xs font-semibold tracking-wide text-white uppercase flex items-center gap-1.5">
            <Radio
              className={`w-3.5 h-3.5 ${
                !settings.streamEnabled ? 'text-purple-400' : isLive ? 'text-emerald-400' : 'text-slate-300'
              }`}
            />
            {!settings.streamEnabled
              ? 'CAMERA TẮT'
              : isLive
              ? (hlsUrl ? 'LIVE HLS' : 'LIVE WEBRTC')
              : isConnecting
              ? 'CONNECTING...'
              : 'OFFLINE'}
          </span>
          <span className="hidden sm:inline-block text-xs text-slate-300/80 font-mono">
            | {deviceName}
          </span>
          {settings.online && settings.showFps && settings.streamEnabled && (
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono text-[11px] font-bold">
              {settings.fps > 0 ? `${settings.fps.toFixed(1)} FPS` : 'FPS ON'}
            </span>
          )}
        </div>

        {/* Remote Mode Switcher */}
        <div className="flex items-center gap-2">
          <div className="flex bg-slate-800/90 backdrop-blur-md rounded-lg p-0.5 border border-slate-700">
            <button
              type="button"
              disabled={isSwitchingMode}
              onClick={() => handleSwitchMode('CHECK_IN')}
              aria-pressed={activeMode === 'CHECK_IN'}
              className={`px-3 py-1 text-[11px] font-bold rounded-md transition-all ${
                activeMode === 'CHECK_IN'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              VÀO CA
            </button>
            <button
              type="button"
              disabled={isSwitchingMode}
              onClick={() => handleSwitchMode('CHECK_OUT')}
              aria-pressed={activeMode === 'CHECK_OUT'}
              className={`px-3 py-1 text-[11px] font-bold rounded-md transition-all ${
                activeMode === 'CHECK_OUT'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              TAN CA
            </button>
          </div>

          <button
            type="button"
            onClick={startConnection}
            title="Làm mới kết nối"
            aria-label="Làm mới kết nối"
            className="p-1.5 rounded-lg bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-700/80 transition-all border border-slate-700"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isConnecting ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title="Xem toàn màn hình"
            aria-label="Xem toàn màn hình"
            className="p-1.5 rounded-lg bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-700/80 transition-all border border-slate-700"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Video Element Viewport */}
      <div className="relative flex-1 min-h-0 w-full bg-slate-950 flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-500 ${
            isLive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Stream Paused Standby Overlay */}
        {!settings.streamEnabled ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/95 z-20 animate-in fade-in duration-200">
            <div className="w-14 h-14 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center mb-3.5 shadow-lg shadow-purple-950/50">
              <VideoOff className="w-7 h-7 text-purple-400" />
            </div>
            <h4 className="text-sm sm:text-base font-bold text-white mb-1">Camera Kiosk Đã Tắt</h4>
            <p className="text-xs text-slate-300 max-w-sm mb-4 leading-relaxed">
              Camera phần cứng trên Kiosk đã được tắt hoàn toàn (không lấy hình, không phát luồng video). Nhận diện khuôn mặt và điểm danh tạm ngừng cho đến khi bạn bật lại camera.
            </p>
            <button
              type="button"
              onClick={toggleStream}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-purple-600 hover:bg-purple-500 text-white transition-all shadow-md shadow-purple-600/30 flex items-center gap-2 cursor-pointer"
            >
              <Video className="w-4 h-4" /> Bật lại Camera
            </button>
          </div>
        ) : !isLive ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/90 z-10">
            {isConnecting ? (
              <>
                <div className="w-12 h-12 rounded-full border-4 border-emerald-500/20 border-t-emerald-500 animate-spin mb-4" />
                <p className="text-sm font-medium text-slate-200">Đang kết nối {hlsUrl ? 'HLS' : 'WebRTC'} tới MediaMTX...</p>
                <p className="text-xs text-slate-300 font-mono mt-1">{hlsUrl || streamUrl}</p>
              </>
            ) : (
              <>
                <div className="w-12 h-12 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mb-3">
                  <VideoOff className="w-6 h-6 text-red-400" />
                </div>
                <h4 className="text-sm font-semibold text-slate-200 mb-1">Chưa thể kết nối tới Camera Edge</h4>
                <p className="text-xs text-slate-300 max-w-sm mb-4">
                  {errorMsg || 'Vui lòng kiểm tra Raspberry Pi đã chạy lệnh "python edge_client.py" và MediaMTX Server đang mở.'}
                </p>
                <button
                  type="button"
                  onClick={startConnection}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-all shadow-md flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Thử kết nối lại
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>

      {/* Bottom Info Footer */}
      <div className="grid grid-cols-3 h-14 shrink-0 gap-3 items-center whitespace-nowrap overflow-hidden px-4 bg-slate-900 border-t border-slate-800 text-xs text-slate-300">
        <div className="flex min-w-0 items-center gap-1.5 font-medium text-slate-300">
          <Video className="w-3.5 h-3.5 shrink-0 text-blue-400" />
          <span className="shrink-0">Kênh:</span>
          <span className="truncate text-emerald-400 font-mono" title={!settings.streamEnabled ? 'STREAM PAUSED' : `${hlsUrl ? 'HLS' : 'WebRTC WHEP'} (${iceState.toUpperCase()})`}>{!settings.streamEnabled ? 'STREAM PAUSED' : `${hlsUrl ? 'HLS' : 'WebRTC WHEP'} (${iceState.toUpperCase()})`}</span>
        </div>
        <div className="flex min-w-0 items-center gap-1.5" title="AI Pipeline: SCRFD + MiniFASNet R7 + ArcFace">
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-blue-400" />
          <span className="shrink-0">AI Pipeline:</span>
          <span className="truncate text-slate-200 font-mono">SCRFD + MiniFASNet R7 + ArcFace</span>
        </div>

        <div className="flex min-w-0 items-center gap-2" title={`Chế độ hiện tại: ${activeMode === 'CHECK_IN' ? 'CHECK-IN' : activeMode === 'CHECK_OUT' ? 'CHECK-OUT' : activeMode === 'AUTO' ? 'TỰ ĐỘNG (AUTO)' : 'TẮT / CHỜ CẢM BIẾN'}`}>
          <span className="shrink-0 text-[11px] text-slate-300">Chế độ hiện tại:</span>
          <span
            className={`truncate min-w-0 px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
              activeMode === 'CHECK_IN'
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                : activeMode === 'CHECK_OUT'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                : activeMode === 'AUTO'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-slate-700/60 text-slate-200 border border-slate-500/60'
            }`}
          >
            {activeMode === 'CHECK_IN' ? 'CHECK-IN' : activeMode === 'CHECK_OUT' ? 'CHECK-OUT' : activeMode === 'AUTO' ? 'TỰ ĐỘNG (AUTO)' : 'TẮT / CHỜ CẢM BIẾN'}
          </span>
        </div>
      </div>
    </div>
  );
};
