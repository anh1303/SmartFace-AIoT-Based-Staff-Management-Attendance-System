"""
cd SmartFace-AIoT-Based-Staff-Management-Attendance-System/face_auth
uvicorn api_service:app --host 0.0.0.0 --port 5000 --reload
"""

import base64
import io
import os
import secrets
from threading import BoundedSemaphore
import sys
import warnings
from typing import Annotated, List, Optional
from uuid import UUID
import cv2
from PIL import Image
from enrollment.avatar import enrollment_avatar
import numpy as np
from fastapi import FastAPI, HTTPException, Header, Depends
from pydantic import BaseModel, Field

import config
from alignment.aligner import get_input_face
from database.vector_db import VectorDB
from detection.detector import FaceDetector
from enrollment.enroll import build_identity_embedding
from recognition.embedder import FaceEmbedder
from remote_extraction import AlignedFaceExtractor
from face_login.http import build_router as build_face_login_router
from types import SimpleNamespace

# Reconfigure stdout/stderr to UTF-8
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

app = FastAPI(
    title="SmartFace AIoT — Internal Face Auth Service",
    description="Dịch vụ trích xuất vector khuôn mặt và quản lý sinh trắc học nội bộ",
    version="1.0.0",
)

# Global model & DB singletons
detector: Optional[FaceDetector] = None
embedder: Optional[FaceEmbedder] = None
db: Optional[VectorDB] = None
remote_extractor: Optional[AlignedFaceExtractor] = None
remote_slot = BoundedSemaphore(1)
login_pad = None
pad_state: str = "disabled"  # disabled | loading | ready | failed


def _face_login_enabled() -> bool:
    return os.getenv("FACE_LOGIN_ENABLED", "false").lower() == "true"


def _load_pad_predictor():
    from antispoof.predictor import AntiSpoofPredictor
    return AntiSpoofPredictor()


@app.on_event("startup")
def startup_event():
    global detector, embedder, db, remote_extractor, login_pad, pad_state
    print("[api_service] Loading models...")
    detector = FaceDetector(
        model_name=config.MODEL_PACK_NAME,
        ctx_id=config.MODEL_CTX_ID,
        det_size=config.DETECTOR_DET_SIZE,
        conf_thresh=config.DETECTOR_CONF_THRESH,
        min_face_size=config.DETECTOR_MIN_FACE_SIZE,
    )
    print(f"[api_service] Detector loaded: {config.APP_DETECTOR}")
    embedder = FaceEmbedder(
        model_name=config.MODEL_PACK_NAME,
        ctx_id=config.MODEL_CTX_ID,
    )
    remote_extractor = AlignedFaceExtractor(
        embedder._model.session, embedder._model.model_file, config.EMBEDDING_MODEL_VERSION,
    )
    print(f"[api_service] Embedder loaded: {config.MODEL_PACK_NAME}")
    db = VectorDB(
        conninfo=config.DB_CONN_INFO,
        min_size=config.DB_POOL_MIN_SIZE,
        max_size=config.DB_POOL_MAX_SIZE,
        pool_timeout=config.DB_POOL_TIMEOUT_SECONDS,
        query_timeout_ms=config.DB_QUERY_TIMEOUT_MS,
    )
    print(
        f"[api_service] VectorDB pool ready: min={config.DB_POOL_MIN_SIZE}, "
        f"max={config.DB_POOL_MAX_SIZE}, pool_timeout={config.DB_POOL_TIMEOUT_SECONDS}s, "
        f"query_timeout={config.DB_QUERY_TIMEOUT_MS}ms"
    )
    # Preload PAD so the first streaming frame is not delayed by ONNX session creation.
    if not _face_login_enabled():
        login_pad = None
        pad_state = "disabled"
        print("[api_service] Ready on :5000 (face_login=disabled)")
        return

    pad_state = "loading"
    try:
        login_pad = _load_pad_predictor()
        pad_state = "ready"
        print("[api_service] Face login PAD preloaded")
        print("[api_service] Ready on :5000 (face_login=ready)")
    except Exception as exc:
        login_pad = None
        pad_state = "failed"
        print(f"[api_service] Face login PAD preload failed: {type(exc).__name__}")
        print("[api_service] Started in DEGRADED state on :5000 (face_login=failed)")


@app.on_event("shutdown")
def shutdown_event():
    global db
    if db is not None:
        db.close()
        print("[CLEANUP] Đã đóng kết nối VectorDB pool.")


MAX_ENROLL_IMAGE_B64_CHARS = 2_500_000
MAX_ENROLL_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MB decoded image cap
MAX_ENROLL_IMAGE_DIM = 4096
MAX_ENROLL_IMAGE_PIXELS = 8_388_608  # 8 MP cap against decompression bombs
ALLOWED_ENROLL_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}


def _decode_enroll_image(b64_str: str) -> Optional[np.ndarray]:
    """Decode and validate an enrollment image with strict byte & pixel bounds before OpenCV decode."""
    if not isinstance(b64_str, str) or not b64_str:
        return None
    if "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]
    if len(b64_str) > MAX_ENROLL_IMAGE_B64_CHARS:
        return None
    img_bytes = base64.b64decode(b64_str, validate=True)
    if not img_bytes or len(img_bytes) > MAX_ENROLL_IMAGE_BYTES:
        return None
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(img_bytes)) as pil_img:
            width, height = pil_img.size
            if (
                pil_img.format not in ALLOWED_ENROLL_IMAGE_FORMATS
                or not (1 <= width <= MAX_ENROLL_IMAGE_DIM and 1 <= height <= MAX_ENROLL_IMAGE_DIM)
                or width * height > MAX_ENROLL_IMAGE_PIXELS
            ):
                return None
    np_arr = np.frombuffer(img_bytes, dtype=np.uint8)
    img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    if img is None or img.shape[0] != height or img.shape[1] != width:
        return None
    return img


class EnrollRequest(BaseModel):
    model_config = {"extra": "forbid"}
    employee_code: str = Field(..., min_length=1, max_length=50)
    images_base64: List[Annotated[str, Field(min_length=16, max_length=MAX_ENROLL_IMAGE_B64_CHARS)]] = Field(
        ..., min_length=1, max_length=10
    )
    operation_id: Optional[UUID] = None


@app.get("/health/live")
def health_live():
    """Liveness probe for Docker/orchestrator: never queries the database."""
    if detector is None or embedder is None or db is None:
        raise HTTPException(status_code=503, detail="Face Auth is starting")
    return {
        "status": "alive",
        "model_version": config.EMBEDDING_MODEL_VERSION,
        "pad_state": pad_state,
    }


@app.get("/health/ready")
def health_ready():
    """Readiness probe: checks core models, required PAD state, and DB connectivity with timeout."""
    if detector is None or embedder is None or db is None:
        raise HTTPException(status_code=503, detail="Face Auth is not ready")
    if _face_login_enabled() and (pad_state != "ready" or login_pad is None):
        raise HTTPException(status_code=503, detail="Face Auth PAD model is not ready")
    try:
        db.check_connection()
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Face Auth database is not ready: {type(exc).__name__}",
        ) from exc
    return {
        "status": "ready",
        "model_version": config.EMBEDDING_MODEL_VERSION,
        "pad_state": pad_state,
    }


@app.get("/health")
def health_check():
    """Backward-compatible readiness endpoint."""
    return health_ready()


def require_internal_key(x_face_auth_key: str = Header(default="")):
    expected = os.getenv("FACE_AUTH_INTERNAL_KEY", "")
    if len(expected) < 32:
        raise HTTPException(503, "Server extraction is not configured")
    if not secrets.compare_digest(expected.encode(), x_face_auth_key.encode()):
        raise HTTPException(401, "Invalid internal credentials")


@app.post("/internal/enroll", dependencies=[Depends(require_internal_key)])
def enroll_faces(req: EnrollRequest):
    """
    Trích xuất vector khuôn mặt từ danh sách ảnh base64 và lưu vào database.
    """
    if detector is None or embedder is None or db is None:
        raise HTTPException(status_code=503, detail="Dịch vụ chưa sẵn sàng, đang khởi tạo model...")

    if req.operation_id:
        receipt = db.enrollment_receipt(str(req.operation_id))
        if receipt:
            return receipt

    embeddings = []
    avatar_image = None
    failed_count = 0
    failures = {"decode": 0, "no_face": 0, "multiple_faces": 0, "alignment": 0, "embedding": 0}

    for b64_str in req.images_base64:
        try:
            img = _decode_enroll_image(b64_str)
            if img is None:
                failed_count += 1
                failures["decode"] += 1
                continue
        except Exception:
            failures["decode"] += 1
            failed_count += 1
            continue

        detections = detector.detect(img)
        if len(detections) == 0:
            failures["no_face"] += 1
            failed_count += 1
            continue

        # Nếu có nhiều hơn 1 khuôn mặt, bỏ qua ảnh này
        if len(detections) > 1:
            failures["multiple_faces"] += 1
            failed_count += 1
            continue

        best = max(detections, key=lambda d: d.get("score", 0.0))
        aligned = get_input_face(img, best["bbox"], best.get("landmarks"), embedder.input_size)
        if aligned is None:
            failures["alignment"] += 1
            failed_count += 1
            continue

        emb = embedder.embed_aligned(aligned)
        if emb is not None:
            embeddings.append(emb)
            if req.operation_id and avatar_image is None:
                avatar_image = img.copy()
        else:
            failures["embedding"] += 1
            failed_count += 1

    if len(embeddings) == 0:
        labels = {"decode": "ảnh không đọc được (hãy dùng JPEG/PNG)", "no_face": "không thấy mặt rõ hoặc mặt quá nhỏ", "multiple_faces": "ảnh có nhiều khuôn mặt", "alignment": "không căn chỉnh được mặt", "embedding": "không trích xuất được đặc trưng"}
        reasons = "; ".join(f"{count} {labels[key]}" for key, count in failures.items() if count)
        raise HTTPException(status_code=400, detail=f"Không phát hiện được khuôn mặt hợp lệ: {reasons}. Hãy chụp lại một người, đủ sáng, mặt gần camera.")

    centroid, warnings, valid_embeddings = build_identity_embedding(embeddings, outlier_threshold=0.35)

    total_images = len(req.images_base64)
    detected_faces = len(embeddings)
    n_samples_used = len(valid_embeddings)
    n_outliers_removed = len(embeddings) - len(valid_embeddings)
    extraction_rate = round((detected_faces / total_images) * 100, 1) if total_images > 0 else 0.0
    valid_rate = round((n_samples_used / total_images) * 100, 1) if total_images > 0 else 0.0

    if failed_count > 0:
        warnings.append(f"{failed_count}/{total_images} ảnh không trích xuất được khuôn mặt")

    result = {
        "status": "ok",
        "employee_code": req.employee_code,
        "total_images": total_images,
        "detected_faces": detected_faces,
        "n_samples_used": n_samples_used,
        "n_outliers_removed": n_outliers_removed,
        "extraction_rate": extraction_rate,
        "valid_rate": valid_rate,
        "message": f"Trích xuất thành công {detected_faces}/{total_images} khung hình khuôn mặt (tỉ lệ: {extraction_rate}%).",
        "warnings": warnings,
    }

    is_ignored = False
    try:
        _, _, is_ignored = db.upsert(
            employee_code=req.employee_code,
            individual_embeddings=valid_embeddings,
            mean_embedding=centroid,
            model_version=config.EMBEDDING_MODEL_VERSION,
            overwrite=True,
            save_individuals=True,
            operation_id=str(req.operation_id) if req.operation_id else None,
            operation_result=result,
            avatar_url=enrollment_avatar(avatar_image) if req.operation_id else None,
        )
    except ValueError as ve:
        raise HTTPException(status_code=404, detail=str(ve))
    except Exception as e:
        print(f"[api_service] Enrollment DB write failed: {type(e).__name__}")
        raise HTTPException(status_code=500, detail=f"Lỗi khi lưu embeddings ({type(e).__name__})")

    if req.operation_id:
        if is_ignored:
            return db.enrollment_receipt(str(req.operation_id)) or {**result, "operation_id": str(req.operation_id)}
        return {**result, "operation_id": str(req.operation_id)}
    return result



@app.delete("/internal/enroll/{employee_code}", dependencies=[Depends(require_internal_key)])
def delete_employee_faces(employee_code: str):
    """
    Xóa toàn bộ vector sinh trắc học của nhân viên theo employee_code.
    KHÔNG đổi employees.status — Backend quản lý việc này.
    """
    if db is None:
        raise HTTPException(status_code=503, detail="Dịch vụ chưa sẵn sàng")

    with db.pool.connection() as conn:
        with conn.transaction():
            db.apply_query_timeout(conn)
            row = conn.execute(
                "SELECT id FROM employees WHERE employee_code = %s;",
                (employee_code,)
            ).fetchone()

            if not row:
                raise HTTPException(status_code=404, detail="Employee not found")

            emp_uuid = row[0]
            conn.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (f"biometric:{emp_uuid}",))
            active = conn.execute("SELECT 1 FROM background_operations WHERE type = 'biometric.enroll' AND status IN ('queued', 'running') AND payload->>'employeeId' = %s", (str(emp_uuid),)).fetchone()
            if active:
                raise HTTPException(409, "Đang cập nhật khuôn mặt nền; chờ tác vụ hoàn tất trước khi xóa.")
            conn.execute(
                "DELETE FROM face_embeddings WHERE employee_id = %s;",
                (emp_uuid,)
            )

    return {"status": "ok", "employee_code": employee_code}


class AlignedEmbeddingRequest(BaseModel):
    model_config = {"extra": "forbid"}
    request_id: str = Field(..., pattern=r"^[a-f0-9]{32}$")
    image_png_b64: str = Field(..., min_length=44, max_length=60000)
    model_sha256: str = Field(..., pattern=r"^[a-f0-9]{64}$")
    model_version: str = Field(..., min_length=1, max_length=80)


@app.post("/internal/face-embedding", dependencies=[Depends(require_internal_key)])
def extract_aligned_embedding(req: AlignedEmbeddingRequest):
    # Extraction only: never search identities or write attendance from this endpoint.
    if remote_extractor is None:
        raise HTTPException(503, "ArcFace is not ready")
    if not remote_slot.acquire(blocking=False):
        raise HTTPException(429, "ArcFace is busy; retry with a fresh frame")
    try:
        return {"request_id": req.request_id, **remote_extractor.extract(
            req.image_png_b64, req.model_sha256, req.model_version,
        )}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(503, "ArcFace extraction failed") from exc
    finally:
        remote_slot.release()


def get_face_login_models():
    if not _face_login_enabled() or detector is None or embedder is None:
        return None
    if pad_state != "ready" or login_pad is None:
        return None
    return SimpleNamespace(detector=detector, embedder=embedder, predictor=login_pad)


app.include_router(build_face_login_router(get_face_login_models, require_internal_key))
