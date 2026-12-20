"""
Module Live Streaming video qua FFmpeg Stdin Pipe
Phát luồng H.264 qua RTSP tới MediaMTX Server.
"""

import subprocess
import os
import select
import threading
import queue
import time
import cv2
import numpy as np


class RTSPStreamer:
    """Nén video H.264 thời gian thực qua FFmpeg pipe."""

    def __init__(self, rtsp_url: str, width: int, height: int, fps: int, enabled: bool = True):
        self.rtsp_url = rtsp_url
        self.width = width
        self.height = height
        self.fps = min(15, max(5, int(fps)))
        self.enabled = enabled
        self.process = None

        self._frames = queue.Queue(maxsize=1)
        self._stop = threading.Event()
        self._worker = None
        if self.enabled:
            self._worker = threading.Thread(target=self._run, daemon=True)
            self._worker.start()

    def start_ffmpeg(self):
        self._close_process()
        # Một keyframe mỗi giây giúp HLS cắt phân đoạn đều.
        gop_size = self.fps
        command = [
            "ffmpeg",
            "-y",
            "-loglevel", "warning",
            "-nostats",
            "-f", "rawvideo",
            "-vcodec", "rawvideo",
            "-pix_fmt", "bgr24",
            "-s", f"{self.width}x{self.height}",
            "-r", str(self.fps),
            "-i", "-",
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-preset", "ultrafast",
            "-tune", "zerolatency",
            "-g", str(gop_size),
            "-keyint_min", str(max(2, gop_size // 2)),
            "-sc_threshold", "0",
            "-b:v", "800k",
            "-f", "rtsp",
            "-rtsp_transport", "tcp",
            self.rtsp_url
        ]
        try:
            self.process = subprocess.Popen(
                command, stdin=subprocess.PIPE, stderr=subprocess.PIPE
            )
            os.set_blocking(self.process.stdin.fileno(), False)
            if self.process.stderr:
                os.set_blocking(self.process.stderr.fileno(), False)
            print(f"[STREAM] Đang đẩy luồng video RTSP tới MediaMTX: {self.rtsp_url}")
        except FileNotFoundError:
            print("[STREAM WARN] Không tìm thấy lệnh 'ffmpeg'! Live stream tạm tắt.")
            self.process = None
        except Exception as e:
            print(f"[STREAM ERROR] Không thể khởi chạy FFmpeg: {e}")
            self.process = None

    def write_frame(self, frame: np.ndarray):
        if not self.enabled or self._stop.is_set():
            return
        if frame.shape[1] != self.width or frame.shape[0] != self.height:
            frame = cv2.resize(frame, (self.width, self.height))
        snapshot = frame.copy()
        try:
            self._frames.put_nowait(snapshot)
        except queue.Full:
            try: self._frames.get_nowait()
            except queue.Empty: pass
            try: self._frames.put_nowait(snapshot)
            except queue.Full: pass

    def _run(self):
        frame_interval = 1 / self.fps
        latest_frame = None
        last_capture_at = 0.0
        next_frame_at = time.monotonic()
        startup_until = 0.0
        while not self._stop.is_set():
            if not self.enabled:
                latest_frame = None
                self._stop.wait(0.1)
                continue
            if self._stop.wait(max(0, next_frame_at - time.monotonic())):
                break
            try:
                if latest_frame is None:
                    latest_frame = self._frames.get(timeout=0.2)
                    last_capture_at = time.monotonic()
                else:
                    try:
                        latest_frame = self._frames.get_nowait()
                        last_capture_at = time.monotonic()
                    except queue.Empty:
                        if time.monotonic() - last_capture_at > 10:
                            latest_frame = None
                            self._close_process()
                            continue

                if self.process is None or self.process.poll() is not None:
                    self.start_ffmpeg()
                    if self.process is None:
                        self._stop.wait(3)
                        continue
                    startup_until = time.monotonic() + 8
                process = self.process
                if process is None or not self.enabled:
                    continue

                tick = time.monotonic()
                next_frame_at = tick + frame_interval
                data = memoryview(latest_frame).cast('B')
                # FFmpeg can stop reading stdin while it negotiates RTSP with Railway.
                deadline = max(tick + 0.8, startup_until)
                fd = process.stdin.fileno()
                while data and not self._stop.is_set():
                    if time.monotonic() > deadline:
                        # A partial raw frame cannot be followed by a different frame.
                        raise TimeoutError('FFmpeg không nhận đủ dữ liệu của một khung hình')
                    if select.select([], [fd], [], 0.05)[1]:
                        try:
                            data = data[os.write(fd, data):]
                        except (BlockingIOError, InterruptedError):
                            pass
            except queue.Empty:
                continue
            except (OSError, ValueError) as exc:
                if self.enabled:
                    print(f'[STREAM] {exc}; khởi động lại sau 3 giây.')
                self._close_process()
                self._stop.wait(3)
        self._close_process()

    def _close_process(self):
        process, self.process = self.process, None
        if process:
            stderr_msg = ""
            if getattr(process, 'stderr', None):
                try:
                    raw = process.stderr.read()
                    if raw:
                        lines = [l.strip() for l in raw.decode('utf-8', errors='ignore').splitlines() if l.strip()]
                        ignored_prefixes = ("conversion failed", "video:", "frame=", "[libx264", "cpb:")
                        error_lines = [
                            l for l in lines
                            if any(k in l.lower() for k in ("error", "failed", "refused", "timeout", "no route", "cannot", "denied", "unreachable"))
                            and not l.lower().startswith(ignored_prefixes)
                        ]
                        if error_lines:
                            stderr_msg = error_lines[-1]
                        else:
                            fallback = [l for l in lines if not l.lower().startswith(ignored_prefixes)]
                            stderr_msg = fallback[-1] if fallback else (lines[-1] if lines else "")
                except Exception:
                    pass
                try:
                    process.stderr.close()
                except Exception:
                    pass
            try:
                process.terminate()
                process.wait(timeout=1)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=1)
            finally:
                if getattr(process, 'stdin', None):
                    try:
                        process.stdin.close()
                    except Exception:
                        pass
            if stderr_msg:
                print(f"[STREAM ERROR] Chi tiết FFmpeg: {stderr_msg}")

    def set_enabled(self, enabled: bool):
        """Kích hoạt hoặc tạm dừng luồng RTSP từ xa."""
        if self.enabled == enabled:
            return
        self.enabled = enabled
        if not enabled:
            print("[STREAM] Tạm dừng luồng RTSP (stream_enabled=False).")
            self._close_process()
        else:
            print("[STREAM] Kích hoạt lại luồng RTSP (stream_enabled=True).")
            if self._worker is None or not self._worker.is_alive():
                self._stop.clear()
                self._worker = threading.Thread(target=self._run, daemon=True)
                self._worker.start()

    def stop(self):
        self._stop.set()
        if self._worker:
            self._worker.join(timeout=4)
