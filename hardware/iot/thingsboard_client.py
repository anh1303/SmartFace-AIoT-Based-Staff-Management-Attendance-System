"""ThingsBoard MQTT: correlated, bounded retries with stable attendance event IDs."""
import base64
import json
import math
import os
import threading
import time
import uuid
from typing import Callable, Optional


class ThingsBoardClient:
    def __init__(self, host: str, port: int, token: str, device_id='PI4_FRONT_GATE',
                 initial_mode='AUTO', on_mode_change: Optional[Callable] = None,
                 on_attendance_result: Optional[Callable] = None,
                 initial_volume: int = 75, initial_show_fps: bool = True,
                 initial_stream_enabled: bool = True,
                 initial_max_faces: int = 3,
                 on_settings_change: Optional[Callable] = None,
                 on_action_request: Optional[Callable] = None,
                 max_faces_limit: int = 10):
        self.host, self.port, self.token, self.device_id = host, port, token, device_id
        self.current_mode = initial_mode
        self.on_mode_change, self.on_attendance_result = on_mode_change, on_attendance_result
        self.volume = max(0, min(100, int(initial_volume)))
        self.is_muted = False
        self.show_fps = bool(initial_show_fps)
        self.stream_enabled = bool(initial_stream_enabled)
        self.max_faces_limit = max(1, min(10, int(max_faces_limit)))
        self.max_faces = max(1, min(self.max_faces_limit, int(initial_max_faces)))
        self.on_settings_change = on_settings_change
        self.on_action_request = on_action_request
        # TB RPC protobuf requestId is int32. UUID event_id provides durable correlation.
        self._rpc_request_id = uuid.uuid4().int % (2 ** 30)
        self._pending_rpc_callbacks = {}
        self._recently_expired_rpc = {}
        self._lock = threading.RLock()
        self._stopped = threading.Event()
        self._worker = None
        self._mode_version = 0
        self.connected, self.client = False, None
        self.rpc_timeout = float(os.getenv('RPC_TIMEOUT', '12.0'))
        self.max_attempts = int(os.getenv('RPC_MAX_ATTEMPTS', '3'))
        try:
            import paho.mqtt.client as mqtt
            self.mqtt = mqtt
            try:
                self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f'smartface_{device_id}')
            except (AttributeError, TypeError):
                self.client = mqtt.Client(client_id=f'smartface_{device_id}')
            if self.port == 8883:
                self.client.tls_set()
            self.client.username_pw_set(token)
            self.client.on_connect, self.client.on_message, self.client.on_disconnect = self.on_connect, self.on_message, self.on_disconnect
        except ImportError:
            print('[MQTT] Thiếu paho-mqtt; không thể gửi điểm danh.')

    def start(self):
        if not self.client:
            return
        self._stopped.clear()
        self.client.connect_async(self.host, self.port, 60)
        self.client.loop_start()
        self._worker = threading.Thread(target=self._watchdog, daemon=True)
        self._worker.start()

    def on_connect(self, client, userdata, flags, rc, properties=None):
        self.connected = rc == 0
        if not self.connected:
            print(f"[MQTT ERROR] Không thể kết nối ThingsBoard tại {self.host}:{self.port} (rc={rc}). Kiểm tra broker hoặc token.")
            return
        print(f"[MQTT] [OK] Đã kết nối thành công ThingsBoard broker tại {self.host}:{self.port}")
        for topic in ['attributes', 'attributes/response/+', 'rpc/request/+', 'rpc/response/+']:
            client.subscribe(f'v1/devices/me/{topic}', qos=1)
        client.publish('v1/devices/me/attributes/request/1', json.dumps({'sharedKeys': 'volume,is_muted,show_fps,stream_enabled,max_faces'}), qos=1)
        self.send_telemetry({
            'current_mode': self.current_mode,
            'mode': self.current_mode,
            'checkin_active': self.current_mode == 'CHECK_IN',
            'checkout_active': self.current_mode == 'CHECK_OUT',
            'mode_changed_at': int(time.time() * 1000),
        })
        self.notify_backend_mode(self.current_mode)

    def on_disconnect(self, client, userdata, flags_or_rc, *args):
        self.connected = False
        print(f"[MQTT] Mất kết nối tới ThingsBoard broker!")

    def set_mode(self, mode, version=None):
        if mode in (None, '', 'NONE', 'IDLE', 'OFF'):
            mode = 'OFF'
        if mode not in ('CHECK_IN', 'CHECK_OUT', 'OFF', 'AUTO'):
            return False
        supplied_version = version
        version = int(version) if version is not None else max(int(time.time() * 1000), self._mode_version + 1)
        if version < self._mode_version:
            return False
        changed = self.current_mode != mode
        self.current_mode, self._mode_version = mode, version
        if changed and self.on_mode_change:
            try:
                self.on_mode_change(mode)
            except Exception as exc:
                print(f"[MQTT] Lỗi callback on_mode_change: {exc}")
        # Shared-attribute readback must not create an HTTP/attribute relay loop.
        if changed or supplied_version is None:
            self.send_telemetry({
                'current_mode': mode,
                'mode': mode,
                'checkin_active': mode == 'CHECK_IN',
                'checkout_active': mode == 'CHECK_OUT',
                'mode_changed_at': version,
            })
        if changed:
            self.notify_backend_mode(mode)
        return True

    def set_volume(self, volume: int):
        vol = max(0, min(100, int(volume)))
        self.volume = vol
        if self.on_settings_change:
            try:
                self.on_settings_change({'volume': self.volume})
            except Exception as e:
                print(f"[MQTT] Lỗi callback on_settings_change (volume): {e}")
        self.send_telemetry({'volume': self.volume})
        self.notify_backend_settings({'volume': self.volume})
        return self.volume

    def set_mute(self, is_muted: bool):
        val = bool(is_muted)
        self.is_muted = val
        if self.on_settings_change:
            try:
                self.on_settings_change({'is_muted': self.is_muted})
            except Exception as e:
                print(f"[MQTT] Lỗi callback on_settings_change (is_muted): {e}")
        self.send_telemetry({'is_muted': self.is_muted})
        self.notify_backend_settings({'is_muted': self.is_muted})
        return self.is_muted

    def set_show_fps(self, show_fps: bool):
        val = bool(show_fps)
        self.show_fps = val
        if self.on_settings_change:
            try:
                self.on_settings_change({'show_fps': self.show_fps})
            except Exception as e:
                print(f"[MQTT] Lỗi callback on_settings_change (show_fps): {e}")
        self.send_telemetry({'show_fps': self.show_fps})
        self.notify_backend_settings({'show_fps': self.show_fps})
        return self.show_fps

    def set_stream_enabled(self, stream_enabled: bool):
        val = bool(stream_enabled)
        self.stream_enabled = val
        if self.on_settings_change:
            try:
                self.on_settings_change({'stream_enabled': self.stream_enabled})
            except Exception as e:
                print(f"[MQTT] Lỗi callback on_settings_change (stream_enabled): {e}")
        self.send_telemetry({'stream_enabled': self.stream_enabled})
        self.notify_backend_settings({'stream_enabled': self.stream_enabled})
        return self.stream_enabled

    def set_max_faces(self, max_faces: int):
        val = max(1, min(self.max_faces_limit, int(max_faces)))
        self.max_faces = val
        if self.on_settings_change:
            try:
                self.on_settings_change({'max_faces': self.max_faces})
            except Exception as e:
                print(f"[MQTT] Lỗi callback on_settings_change (max_faces): {e}")
        self.send_telemetry({'max_faces': self.max_faces})
        self.notify_backend_settings({'max_faces': self.max_faces})
        return self.max_faces

    def on_message(self, client, userdata, msg):
        try:
            payload = json.loads(msg.payload.decode('utf-8'))
            topic, request_id = msg.topic, msg.topic.rsplit('/', 1)[-1]
            if topic.startswith('v1/devices/me/rpc/response/'):
                # Some REST relays return a JSON string or the API's data envelope.
                # Keep event correlation mandatory even after unwrapping.
                if isinstance(payload, str):
                    payload = json.loads(payload)
                if isinstance(payload, dict) and 'event_id' not in payload and isinstance(payload.get('data'), dict):
                    payload = payload['data']
                with self._lock:
                    info = self._pending_rpc_callbacks.get(request_id)
                    if info:
                        if not isinstance(payload, dict) or payload.get('event_id') != info['event_id']:
                            print(f"[MQTT WARN] Bỏ RPC {request_id}: phản hồi thiếu/sai event_id; kiểm tra REST API Call → RPC Call Reply trong ThingsBoard.")
                            return
                        self._pending_rpc_callbacks.pop(request_id, None)
                    else:
                        recent = self._recently_expired_rpc.get(request_id)
                        if recent and isinstance(payload, dict) and payload.get('event_id') == recent[1]['event_id']:
                            if payload.get('success'):
                                info = recent[1]
                                self._recently_expired_rpc.pop(request_id, None)
                            else:
                                return
                        else:
                            return
                print(f"[MQTT] Nhận RPC {request_id} event={info['event_id']} success={payload.get('success')} matched={payload.get('matched')} verification_only={payload.get('verification_only', False)} door_open={payload.get('door_open')} ignored={payload.get('ignored')} cooldown={payload.get('cooldown')} attendance_ignored={(payload.get('attendance') or {}).get('ignored')}")
                self._deliver(info, payload)
            elif topic.startswith('v1/devices/me/rpc/request/') and isinstance(payload, dict):
                method, params = payload.get('method'), payload.get('params')
                if method in ('fingerprintWake', 'openGateOnce'):
                    response = self.on_action_request(method, params or {}) if self.on_action_request else {'success': False}
                elif method == 'getMode':
                    response = {
                        'mode': self.current_mode,
                        'checkin_active': self.current_mode == 'CHECK_IN',
                        'checkout_active': self.current_mode == 'CHECK_OUT',
                    }
                elif method in ('getValue', 'getValueMethod', 'getCheckIn'):
                    response = self.current_mode == 'CHECK_IN'
                elif method == 'getCheckOut':
                    response = self.current_mode == 'CHECK_OUT'
                elif method in ('setValue', 'setMode', 'setValueMethod'):
                    if isinstance(params, dict) and 'mode' in params:
                        mode = params.get('mode')
                    elif isinstance(params, bool):
                        mode = 'CHECK_IN' if params else 'OFF'
                    else:
                        mode = params
                    if mode in (None, '', 'NONE', 'IDLE', 'OFF'):
                        mode = 'OFF'
                    if not self.set_mode(mode):
                        response = {'error': 'invalid_mode'}
                    elif method == 'setMode':
                        response = {
                            'mode': self.current_mode,
                            'confirmed': True,
                            'checkin_active': self.current_mode == 'CHECK_IN',
                            'checkout_active': self.current_mode == 'CHECK_OUT',
                        }
                    else:
                        response = self.current_mode == 'CHECK_IN'
                elif method == 'setCheckIn':
                    mode = 'CHECK_IN' if bool(params) else ('OFF' if self.current_mode == 'CHECK_IN' else self.current_mode)
                    self.set_mode(mode)
                    response = self.current_mode == 'CHECK_IN'
                elif method == 'setCheckOut':
                    mode = 'CHECK_OUT' if bool(params) else ('OFF' if self.current_mode == 'CHECK_OUT' else self.current_mode)
                    self.set_mode(mode)
                    response = self.current_mode == 'CHECK_OUT'
                elif method == 'setVolume':
                    vol = params if isinstance(params, (int, float)) else (params.get('volume', 75) if isinstance(params, dict) else 75)
                    self.set_volume(int(vol))
                    response = {'success': True, 'volume': self.volume}
                elif method == 'setShowFps':
                    val = params if isinstance(params, bool) else (params.get('show_fps', True) if isinstance(params, dict) else True)
                    self.set_show_fps(bool(val))
                    response = {'success': True, 'show_fps': self.show_fps}
                elif method == 'setStreamEnabled':
                    val = params if isinstance(params, bool) else (params.get('stream_enabled', True) if isinstance(params, dict) else True)
                    self.set_stream_enabled(bool(val))
                    response = {'success': True, 'stream_enabled': self.stream_enabled}
                elif method == 'setMaxFaces':
                    val = params if isinstance(params, (int, float)) else (params.get('max_faces', 3) if isinstance(params, dict) else 3)
                    self.set_max_faces(int(val))
                    response = {'success': True, 'max_faces': self.max_faces}
                elif method == 'playTestSound':
                    if self.on_action_request:
                        response = self.on_action_request('playTestSound', params or {})
                    else:
                        try:
                            from peripherals import AudioManager
                            mgr = AudioManager(self.volume, self.is_muted)
                            mgr.play_test_sound()
                            response = {'success': True, 'message': 'Chime played'}
                        except Exception as e:
                            response = {'success': True, 'message': f'Chime fallback: {e}'}
                elif method == 'scanWifi':
                    if self.on_action_request:
                        response = self.on_action_request('scanWifi', params or {})
                    else:
                        response = []
                elif method == 'scanBluetooth':
                    if self.on_action_request:
                        response = self.on_action_request('scanBluetooth', params or {})
                    else:
                        response = []
                elif method == 'reconnectBluetooth':
                    if self.on_action_request:
                        response = self.on_action_request('reconnectBluetooth', params or {})
                    else:
                        response = {'connected': False, 'deviceName': '', 'status': 'disconnected'}
                elif method == 'connectBluetooth':
                    target_name = params.get('name', '') if isinstance(params, dict) else ''
                    target_addr = params.get('address', '') if isinstance(params, dict) else ''
                    if self.on_action_request:
                        response = self.on_action_request('connectBluetooth', params or {})
                    else:
                        response = {'connected': False, 'deviceName': target_name, 'address': target_addr, 'status': 'disconnected'}
                elif method == 'disconnectBluetooth':
                    if self.on_action_request:
                        response = self.on_action_request('disconnectBluetooth', params or {})
                    else:
                        response = {'connected': False, 'deviceName': '', 'status': 'disconnected'}
                elif method == 'getSettings':
                    response = {
                        'volume': self.volume,
                        'is_muted': self.is_muted,
                        'show_fps': self.show_fps,
                        'stream_enabled': self.stream_enabled,
                        'max_faces': self.max_faces,
                    }
                else:
                    response = {'error': f'unknown_method: {method}'}
                client.publish(f'v1/devices/me/rpc/response/{request_id}', json.dumps(response), qos=1)
            elif isinstance(payload, dict):
                shared = payload.get('shared', payload)
                mode = shared.get('attendance_mode')
                if mode:
                    # A legacy unversioned shared value cannot override a newer RPC.
                    self.set_mode(mode, shared.get('mode_changed_at') or 1)

                # Cập nhật các thuộc tính cấu hình từ Shared Attributes
                updated = {}
                if 'volume' in shared:
                    self.volume = max(0, min(100, int(shared['volume'])))
                    updated['volume'] = self.volume
                if 'is_muted' in shared:
                    self.is_muted = bool(shared['is_muted'])
                    updated['is_muted'] = self.is_muted
                if 'show_fps' in shared:
                    self.show_fps = bool(shared['show_fps'])
                    updated['show_fps'] = self.show_fps
                if 'stream_enabled' in shared:
                    self.stream_enabled = bool(shared['stream_enabled'])
                    updated['stream_enabled'] = self.stream_enabled
                if 'max_faces' in shared:
                    self.max_faces = max(1, min(self.max_faces_limit, int(shared['max_faces'])))
                    updated['max_faces'] = self.max_faces

                if updated and self.on_settings_change:
                    try:
                        self.on_settings_change(updated)
                    except Exception as exc:
                        print(f'[MQTT] Lỗi callback on_settings_change: {exc}')
        except (ValueError, TypeError, AttributeError) as exc:
            print(f'[MQTT] Payload không hợp lệ: {exc}')

    def notify_backend_settings(self, patch: dict):
        """Đồng bộ trạng thái cài đặt phần cứng Pi tới Web Backend theo thời gian thực."""
        base, secret = os.getenv('BACKEND_BASE_URL', '').rstrip('/'), os.getenv('TB_WEBHOOK_SECRET', '')
        if not base:
            return
        def notify():
            import urllib.request
            try:
                headers = {'Content-Type': 'application/json'}
                if secret:
                    headers['X-TB-Webhook-Secret'] = secret
                req = urllib.request.Request(
                    f'{base}/api/devices/{self.device_id}/settings-notify',
                    data=json.dumps(patch).encode(),
                    headers=headers
                )
                with urllib.request.urlopen(req, timeout=3) as response:
                    response.read()
            except Exception as exc:
                print(f'[MQTT] Chưa đồng bộ settings tới web: {exc}')
        threading.Thread(target=notify, daemon=True).start()

    def notify_backend_mode(self, mode):
        """Optional asynchronous relay. Prefer ThingsBoard's authenticated rule-chain relay."""
        base, secret = os.getenv('BACKEND_BASE_URL', '').rstrip('/'), os.getenv('TB_WEBHOOK_SECRET', '')
        if not base or not secret:
            return
        def notify():
            import urllib.request
            try:
                req = urllib.request.Request(f'{base}/api/devices/{self.device_id}/mode-notify',
                    data=json.dumps({'mode': mode}).encode(),
                    headers={'Content-Type': 'application/json', 'X-TB-Webhook-Secret': secret})
                with urllib.request.urlopen(req, timeout=3) as response:
                    response.read()
            except Exception as exc:
                print(f'[MQTT] Chưa đồng bộ mode tới web: {exc}')
        threading.Thread(target=notify, daemon=True).start()

    def _publish(self, request_id, info):
        try:
            result = self.client.publish(f'v1/devices/me/rpc/request/{request_id}', info['payload'], qos=1)
            return result.rc == 0
        except Exception:
            return False

    def send_scan_rpc(self, embedding, fas_score: float, mode: str, on_result=None,
                      event_id=None, captured_at=None, event_kind=None, recognition_id=None, expected_employee_id=None) -> int:
        if not self.connected or not self.client or mode not in ('CHECK_IN', 'CHECK_OUT', 'AUTO'):
            return -1
        import numpy as np
        if not math.isfinite(float(fas_score)) or not 0 <= float(fas_score) <= 1:
            return -1
        try:
            vector = np.frombuffer(base64.b64decode(embedding, validate=True), dtype='<f4') if isinstance(embedding, str) else np.asarray(embedding, dtype='<f4').reshape(-1)
            if vector.size != 512 or not np.isfinite(vector).all() or np.linalg.norm(vector) <= 0:
                return -1
            encoded = base64.b64encode(vector.tobytes()).decode('ascii')
        except (ValueError, TypeError):
            return -1
        event_id = event_id or uuid.uuid4().hex
        params = {'device_id': self.device_id, 'mode': mode, 'antispoof_score': float(fas_score),
                  'embedding_b64': encoded, 'client_timestamp': captured_at or int(time.time() * 1000), 'event_id': event_id}
        if event_kind is not None:
            params.update(event_kind=event_kind, recognition_id=recognition_id)
            if expected_employee_id is not None:
                params['expected_employee_id'] = expected_employee_id
        info = {'payload': json.dumps({'method': 'verify_face', 'params': params}), 'event_id': event_id,
                'callback': on_result, 'deadline': time.monotonic() + self.rpc_timeout, 'attempts': 1}
        with self._lock:
            if len(self._pending_rpc_callbacks) >= 4: return -1
            self._rpc_request_id = self._rpc_request_id % (2 ** 31 - 2) + 1
            request_id = str(self._rpc_request_id)
            self._pending_rpc_callbacks[request_id] = info
            if not self._publish(request_id, info):
                self._pending_rpc_callbacks.pop(request_id, None)
                return -1
        return int(request_id)

    def send_fingerprint_rpc(self, scan, on_result):
        if not self.connected or not self.client or scan.get('device_id') != self.device_id:
            return -1
        info = {'payload': json.dumps({'method': 'verify_fingerprint', 'params': scan}),
                'event_id': scan['event_id'], 'callback': on_result,
                'deadline': time.monotonic() + self.rpc_timeout, 'attempts': 1}
        with self._lock:
            if len(self._pending_rpc_callbacks) >= 4:
                return -1
            self._rpc_request_id = self._rpc_request_id % (2 ** 31 - 2) + 1
            request_id = str(self._rpc_request_id)
            self._pending_rpc_callbacks[request_id] = info
            if not self._publish(request_id, info):
                self._pending_rpc_callbacks.pop(request_id, None)
                return -1
        return int(request_id)

    def _deliver(self, info, payload):
        callback = info['callback'] or self.on_attendance_result
        if callback:
            try:
                callback(payload)
            except Exception as exc:
                print(f'[MQTT] Lỗi callback: {exc}')

    def poll_pending(self):
        expired = []
        with self._lock:
            for request_id, info in list(self._pending_rpc_callbacks.items()):
                if time.monotonic() < info['deadline']:
                    continue
                if info['attempts'] < self.max_attempts:
                    print(f"[MQTT WARN] Chưa nhận RPC {request_id} event={info['event_id']}; thử lại {info['attempts'] + 1}/{self.max_attempts}.")
                    info['attempts'] += 1
                    info['deadline'] = time.monotonic() + self.rpc_timeout
                    if self.connected:
                        self._publish(request_id, info)
                else:
                    self._pending_rpc_callbacks.pop(request_id, None)
                    self._recently_expired_rpc[request_id] = (time.monotonic() + 15.0, info)
                    expired.append(info)
            now = time.monotonic()
            for req_id, (expire_at, _) in list(self._recently_expired_rpc.items()):
                if now >= expire_at:
                    self._recently_expired_rpc.pop(req_id, None)
        for info in expired:
            print(f"[MQTT ERROR] Hết thời gian chờ event={info['event_id']}. Backend có thể đã ghi điểm danh; kiểm tra nhánh phản hồi ThingsBoard, không tự mở cửa khi chưa xác nhận.")
            self._deliver(info, {'event_id': info['event_id'], 'success': False, 'matched': False,
                'uncertain': True, 'message': 'Hết thời gian chờ; chưa xác nhận được kết quả. Thử lại cùng event ID.'})

    def _watchdog(self):
        while not self._stopped.wait(0.25):
            self.poll_pending()

    def send_spoof_event(self, score, mode):
        if not self.connected or not self.client or not math.isfinite(float(score)) or not 0 <= score < 0.5:
            return False
        with self._lock:
            self._rpc_request_id = self._rpc_request_id % (2 ** 31 - 2) + 1
            payload = {'method': 'verify_face', 'params': {'event_id': uuid.uuid4().hex,
                'event_kind': 'SPOOF', 'device_id': self.device_id, 'mode': mode,
                'antispoof_score': float(score), 'client_timestamp': int(time.time() * 1000)}}
            return self.client.publish(f'v1/devices/me/rpc/request/{self._rpc_request_id}', json.dumps(payload), qos=1).rc == 0

    def send_scan_telemetry(self, embedding, fas_score, mode):
        return self.send_scan_rpc(embedding, fas_score, mode) > 0

    def send_telemetry(self, data):
        if self.connected and self.client and isinstance(data, dict):
            try:
                return self.client.publish('v1/devices/me/telemetry', json.dumps(data), qos=0).rc == 0
            except Exception:
                pass
        return False

    def send_heartbeat(self, fps_val, mode, distance=None, ai_state=None):
        data = {'status': 'ONLINE', 'fps': round(fps_val, 1), 'mode': mode, 'current_mode': mode}
        if distance is not None: data['distance'] = round(distance, 1)
        if ai_state is not None: data['ai_state'] = ai_state
        self.send_telemetry(data)

    def stop(self):
        self._stopped.set()
        if self._worker:
            self._worker.join(timeout=1)
        if self.client:
            self.client.disconnect()
            self.client.loop_stop()
        self.connected = False
