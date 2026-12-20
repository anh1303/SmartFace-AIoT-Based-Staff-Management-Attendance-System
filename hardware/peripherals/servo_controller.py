"""
Driver điều khiển Động cơ Servo (SG90 / MG995 / MG996R) mô phỏng đóng/mở cổng:
- Vị trí mặc định (Cửa đóng): 0°
- Chiều Vào ca (CHECK_IN): 90°
- Chiều Ra ca (CHECK_OUT): 90°
- Cơ chế an toàn (Obstacle safety): Giữ cửa mở nếu cảm biến siêu âm vẫn phát hiện người
- Cơ chế chống giật (Anti-jitter): Ngắt xung PWM (servo.angle = None) khi cửa đã đóng
- Hỗ trợ Mock Mode tự động khi chạy trên môi trường không có GPIO/Pi
"""

import os
import threading
import time
from typing import Optional, Callable


class ServoController:
    _settle_at_open_before_close = True

    def __init__(
        self,
        pin: int = 18,
        enabled: bool = True,
        min_pulse_width: float = 0.0005,
        max_pulse_width: float = 0.0025,
    ):
        self.pin = pin
        self.enabled = enabled
        self.min_pulse_width = min_pulse_width
        self.max_pulse_width = max_pulse_width

        self._servo = None
        self._is_mock = False
        self._lock = threading.Lock()
        self._stopping = threading.Event()
        self._worker = None

        # Trạng thái cửa: "CLOSED" (0°), "OPEN_IN" / "OPEN_OUT" (90°)
        self._open_state = "OPEN_IN"
        self.door_state = "CLOSED"
        self.current_angle: Optional[float] = None

        if self.enabled:
            self._init_hardware()

    def _init_hardware(self):
        try:
            from gpiozero import AngularServo
            pin_factory = None
            try:
                from gpiozero.pins.pigpio import PiGPIOFactory
                pin_factory = PiGPIOFactory()
                print("[SERVO] Sử dụng pigpio DMA Hardware PWM (triệt tiêu 100% jitter).")
            except Exception:
                pin_factory = None

            self._servo = AngularServo(
                self.pin,
                min_angle=0,
                max_angle=180,
                min_pulse_width=self.min_pulse_width,
                max_pulse_width=self.max_pulse_width,
                pin_factory=pin_factory,
            )
            # Khởi tạo vị trí 0 độ, sau đó ngắt xung để chống giật
            self._servo.angle = 0
            time.sleep(1.0)
            self._servo.angle = None
            self._is_mock = False
            self.current_angle = None
            print(f"[SERVO] Khởi tạo thành công trên GPIO {self.pin} (Trạng thái: ĐÓNG 0°, PWM Detached).")
        except Exception as e:
            self._is_mock = True
            self._servo = None
            self.current_angle = None
            print(f"[SERVO] [WARN] Không thể khởi tạo gpiozero AngularServo ({e}). Sử dụng Mock Mode!")

    def set_angle(self, angle: Optional[float]):
        """
        Thiết lập góc quay cho Servo.
        Khi angle = None, ngắt tín hiệu PWM để chống rung lắc (jitter) và tránh nóng motor.
        """
        if self._servo and not self._is_mock:
            try:
                self._servo.angle = angle
            except Exception as e:
                print(f"[SERVO] Lỗi đặt góc {angle}: {e}")

        if angle is None:
            self.current_angle = None
        else:
            self.current_angle = float(angle)
            if self.current_angle <= 45.0:
                self.door_state = "CLOSED"
            else:
                self.door_state = self._open_state

    def _move_between(self, start: float, end: float, seconds: float, *, smooth: bool = False):
        """Send intermediate targets using monotonic deadlines."""
        if self._stopping.is_set():
            return
        # Aim for smaller target changes on the smooth Arduino ramp.
        targets_per_second = 60 if smooth else 20
        steps = max(1, round(seconds * targets_per_second))
        started = time.monotonic()
        self.set_angle(start)
        for step in range(1, steps + 1):
            fraction = step / steps
            deadline = started + seconds * fraction
            if self._stopping.wait(max(0.0, deadline - time.monotonic())):
                return
            position = fraction * fraction * (3 - 2 * fraction) if smooth else fraction
            self.set_angle(start + (end - start) * position)

    def open_gate_safe(
        self,
        mode: str,
        is_person_present_fn: Optional[Callable[[], bool]] = None,
        open_seconds: float = 3.0,
        close_delay_seconds: float = 5.0,
        max_hold_seconds: Optional[float] = None,
        detach_after_move: bool = False,
        on_state_change: Optional[Callable[[str], None]] = None,
        travel_seconds: float = 0.0,
        on_complete: Optional[Callable[[bool], None]] = None,
    ) -> bool:
        """Hold open while occupied, then close after continuous absence.

        - travel_seconds: Time to send intermediate angles in each direction.
        - detach_after_move: Release PWM after reaching each target.
        - max_hold_seconds: Giới hạn thời gian mở tối đa chống kẹt cổng vô hạn khi test tại bàn.
        """
        if not self.enabled or self._stopping.is_set():
            return False
        if not self._lock.acquire(blocking=False):
            print('[SERVO] Cổng đang mở; không xếp thêm chu kỳ mở/đóng.')
            return False

        update_guard = None
        lock_path = os.environ.get("SMARTFACE_GATE_LOCK")
        if lock_path:
            import fcntl
            try:
                update_guard = open(lock_path, "a")
                fcntl.flock(update_guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except OSError:
                if update_guard:
                    update_guard.close()
                self._lock.release()
                return False

        def _action():
            opened = False
            completed = False
            try:
                normalized = (mode or 'CHECK_IN').upper()
                self._open_state = 'OPEN_IN' if normalized == 'CHECK_IN' else 'OPEN_OUT'
                target_angle = 90.0
                print(f'[SERVO] Mở cổng {normalized}: {target_angle}°')
                if travel_seconds > 0:
                    self._move_between(0.0, target_angle, travel_seconds)
                    if self._stopping.is_set():
                        return
                    move_time = 0.0  # Start the open hold once the ramp finishes.
                else:
                    self.set_angle(target_angle)
                    move_time = 0.6 if detach_after_move else 1.0
                opened = True
                if on_state_change:
                    on_state_change(self.door_state)
                time.sleep(0.1 if travel_seconds > 0 else move_time)
                if detach_after_move:
                    self.set_angle(None)
                    print('[SERVO] 🔌 Đã ngắt xung PWM tại 90° -> Triệt tiêu rung lắc, motor nghỉ mát.')

                if is_person_present_fn is None:
                    self._stopping.wait(max(0.0, open_seconds - move_time))
                else:
                    absent_since = None
                    sensor_error = False
                    start_open = time.monotonic()
                    while not self._stopping.is_set():
                        # Timeout an toàn tối đa: Tránh kẹt mở vô hạn khi ngồi test tại bàn
                        if max_hold_seconds is not None and (time.monotonic() - start_open) >= max_hold_seconds:
                            print(f'[SERVO] ⚠️ Đạt thời gian mở tối đa ({max_hold_seconds}s) -> Tự động đóng cổng an toàn.')
                            break
                        try:
                            present = is_person_present_fn()
                            sensor_error = False
                        except Exception as exc:
                            # An unreadable sensor cannot confirm an empty doorway.
                            if not sensor_error:
                                print(f'[SERVO WARN] Không đọc được cảm biến; giữ mở: {exc}')
                            sensor_error = True
                            absent_since = None
                            time.sleep(0.1)
                            continue
                        if present:
                            if absent_since is not None:
                                print('[SERVO] Có người trở lại; hủy đếm đóng cửa.')
                            absent_since = None
                        else:
                            if absent_since is None:
                                absent_since = time.monotonic()
                                print(f'[SERVO] Không còn người; chờ {close_delay_seconds:g}s trước khi đóng.')
                            if time.monotonic() - absent_since >= close_delay_seconds:
                                break
                        time.sleep(0.1)
            except (OSError, RuntimeError, ImportError) as exc:
                print(f'[SERVO ERROR] Không hoàn tất mở cổng: {exc}')
            finally:
                try:
                    if travel_seconds > 0 and (self._stopping.is_set() or not opened):
                        return  # close() owns the final position during shutdown.
                    print('[SERVO] Đóng cổng: 0°')
                    if detach_after_move and self._settle_at_open_before_close:
                        # Ổn định lại xung tại 90° (80ms) trước khi kéo về 0° để triệt tiêu glitch giật ngược
                        self.set_angle(target_angle)
                        time.sleep(0.08)
                    if travel_seconds > 0:
                        self._move_between(target_angle, 0.0, travel_seconds)
                        if self._stopping.is_set():
                            return
                    else:
                        self.set_angle(0.0)
                    if on_state_change:
                        on_state_change(self.door_state)
                    time.sleep(0.1 if travel_seconds > 0 else 1.0)
                    self.set_angle(None)
                    completed = opened
                    print('[SERVO] 🔌 Đã đóng cổng 0° và ngắt xung PWM -> Motor nghỉ mát, 0 power.')
                except (OSError, RuntimeError, ImportError) as exc:
                    print(f'[SERVO ERROR] Không hoàn tất đóng cổng: {exc}')
                finally:
                    if update_guard:
                        update_guard.close()
                    self._lock.release()
                    if on_complete:
                        on_complete(completed)

        self._worker = threading.Thread(target=_action, daemon=True)
        try:
            self._worker.start()
            return True
        except Exception:
            if update_guard:
                update_guard.close()
            self._lock.release()
            raise

    def close(self):
        """Giải phóng tài nguyên phần cứng."""
        self._stopping.set()
        if self._worker and self._worker is not threading.current_thread():
            self._worker.join(timeout=1.0)
        try:
            self.set_angle(0)
            time.sleep(1.0)
            self.set_angle(None)
            if self._servo:
                self._servo.close()
                self._servo = None
        except Exception:
            pass
