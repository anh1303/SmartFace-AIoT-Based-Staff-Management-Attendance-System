import { Prisma } from '@prisma/client'
import { prisma } from '../../../config/database.js'
import { AppError } from '../../../common/AppError.js'
import { logAction } from '../../audit-logs/public.js'
import { env } from '../../../config/env.js'
import { acquireBiometricLock, hasActiveEnrollment, ENROLLMENT_CONFLICT_MESSAGE } from '../../operations/public.js'
import { findEmployeeByIdOrCode, assertCanManageEmployee, resolveManagedEmployee, type EmployeeActor } from '../../employees/public.js'

async function resolveEmployeeId(idOrCode: string) {
  const emp = await findEmployeeByIdOrCode(idOrCode)
  if (!emp) throw new AppError(404, 'Employee not found')
  return emp.id
}

export async function getByEmployee(idOrCode: string) {
  const employeeId = await resolveEmployeeId(idOrCode)
  const embeddings = await prisma.face_embeddings.findMany({
    where: {
      employee_id: employeeId,
      is_active: true,
      model_version: env.FACE_AUTH_MODEL_VERSION,
    },
    select: {
      id: true,
      employee_id: true,
      model_version: true,
      embedding_type: true,
      sample_tag: true,
      quality_score: true,
      is_active: true,
      created_at: true,
    },
    orderBy: { created_at: 'desc' },
  })

  return { employeeId, sampleCount: embeddings.length, samples: embeddings }
}

export async function deactivate(idOrCode: string, actor?: EmployeeActor) {
  const employeeId = actor
    ? (await resolveManagedEmployee(actor, idOrCode)).id
    : await resolveEmployeeId(idOrCode)

  await prisma.$transaction(async tx => {
    await acquireBiometricLock(tx, employeeId)
    if (await hasActiveEnrollment(tx, employeeId)) {
      const existingActive = await tx.face_embeddings.findFirst({
        where: { employee_id: employeeId, is_active: true },
        select: { id: true },
      })
      if (!existingActive) {
        throw new AppError(404, 'No active biometric data found for this employee')
      }
      throw AppError.conflict(ENROLLMENT_CONFLICT_MESSAGE)
    }
    const updated = await tx.face_embeddings.updateMany({
      where: { employee_id: employeeId, is_active: true },
      data: { is_active: false },
    })
    if (updated.count === 0) {
      throw new AppError(404, 'No active biometric data found for this employee')
    }
  })
}

export async function removeAll(idOrCode: string, actorUserId?: string, resolvedEmployeeId?: string) {
  const employeeId = resolvedEmployeeId ?? await resolveEmployeeId(idOrCode)
  await prisma.$transaction(async tx => {
    await acquireBiometricLock(tx, employeeId)
    if (await hasActiveEnrollment(tx, employeeId)) {
      const existingAny = await tx.face_embeddings.findFirst({
        where: { employee_id: employeeId },
        select: { id: true },
      })
      if (!existingAny) {
        throw new AppError(404, 'No biometric data found for this employee')
      }
      throw AppError.conflict(ENROLLMENT_CONFLICT_MESSAGE)
    }
    const deleted = await tx.face_embeddings.deleteMany({ where: { employee_id: employeeId } })
    if (deleted.count === 0) {
      throw new AppError(404, 'No biometric data found for this employee')
    }
    await tx.auditLog.create({
      data: {
        userId: actorUserId ?? null,
        action: 'DELETE_BIOMETRIC',
        target_table: 'face_embeddings',
        record_id: employeeId,
        old_values: {
          employee_id: employeeId,
          deleted_samples_count: deleted.count,
        },
      },
    })
  })
}

export async function enrollImages(idOrCode: string, imagesBase64: string[], actorUserId?: string) {
  const emp = await findEmployeeByIdOrCode(idOrCode)
  if (!emp) throw new AppError(404, 'Employee not found')
  const employeeId = emp.id

  if (env.NODE_ENV === 'production' && (!env.FACE_AUTH_INTERNAL_KEY || env.FACE_AUTH_INTERNAL_KEY.length < 32)) {
    throw new AppError(503, 'Dịch vụ xác thực khuôn mặt chưa được cấu hình khóa nội bộ hợp lệ')
  }

  const timeoutMs = env.FACE_AUTH_TIMEOUT_MS || 30000
  let resp: globalThis.Response
  try {
    resp = await fetch(`${env.FACE_AUTH_URL}/internal/enroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Face-Auth-Key': env.FACE_AUTH_INTERNAL_KEY },
      body: JSON.stringify({
        employee_code: emp.employee_code,
        images_base64: imagesBase64,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err: any) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new AppError(504, 'face_auth không phản hồi: Timeout')
    }
    throw new AppError(503, 'Dịch vụ nhận diện khuôn mặt tạm thời không phản hồi')
  }

  if (!resp.ok) {
    if (resp.status === 400) {
      let errMsg = 'Không phát hiện được khuôn mặt hợp lệ trong ảnh tải lên'
      try {
        const errBody = (await resp.json()) as { detail?: unknown; message?: unknown }
        if (typeof errBody.detail === 'string' && errBody.detail.trim()) {
          errMsg = errBody.detail.trim().slice(0, 300)
        } else if (typeof errBody.message === 'string' && errBody.message.trim()) {
          errMsg = errBody.message.trim().slice(0, 300)
        }
      } catch {
        // ignore parse failure
      }
      throw new AppError(400, errMsg)
    }
    if (resp.status === 404) {
      throw new AppError(404, 'Không tìm thấy hồ sơ nhân viên trong hệ thống sinh trắc học')
    }
    if (resp.status === 409) {
      throw new AppError(409, 'Yêu cầu đăng ký khuôn mặt đang được xử lý, vui lòng thử lại sau')
    }
    if (resp.status === 422) {
      throw new AppError(422, 'Dữ liệu ảnh khuôn mặt gửi lên không đúng định dạng')
    }
    throw new AppError(502, 'Dịch vụ nhận diện khuôn mặt gặp lỗi khi xử lý đăng ký, vui lòng thử lại sau')
  }

  const result = (await resp.json()) as {
    status: string
    employee_code: string
    total_images?: number
    detected_faces?: number
    n_samples_used: number
    n_outliers_removed: number
    extraction_rate?: number
    valid_rate?: number
    message?: string
    warnings: string[]
  }

  const total_images = result.total_images ?? imagesBase64.length
  const detected_faces = result.detected_faces ?? result.n_samples_used
  const extraction_rate = result.extraction_rate ?? (total_images > 0 ? Math.round((detected_faces / total_images) * 1000) / 10 : 0)

  await logAction({
    userId: actorUserId,
    action: 'ENROLL_FACE_IMAGES',
    target_table: 'face_embeddings',
    record_id: employeeId,
    new_values: {
      employee_id: employeeId,
      employee_code: emp.employee_code,
      total_images,
      detected_faces,
      n_samples_used: result.n_samples_used,
      n_outliers_removed: result.n_outliers_removed,
      extraction_rate,
      warnings: result.warnings,
    },
  })

  return {
    ...result,
    total_images,
    detected_faces,
    extraction_rate,
    employee_id: employeeId,
  }
}

export async function enrollImagesWithPermissionCheck(
  employeeId: string,
  imagesBase64: string[],
  actorUser?: { id?: string; role?: string }
) {
  await assertCanManageEmployee(actorUser, employeeId)

  return enrollImages(employeeId, imagesBase64, actorUser?.id);
}

export async function removeAllWithPermissionCheck(
  employeeId: string,
  actorUser?: { id?: string; role?: string }
) {
  const emp = await resolveManagedEmployee(actorUser, employeeId)

  return removeAll(emp.id, actorUser?.id, emp.id);
}

export type FaceMatchCandidate = {
  emp_id: string
  employee_code: string
  full_name: string
  avatar_url: string | null
  embedding_type: string
  similarity: number
}

/**
 * Public Contract: Tìm nhân viên khớp với khuôn mặt gần nhất thông qua pgvector (hỗ trợ transaction)
 */
export async function findBestFaceMatch(
  vecLiteral: string,
  tx?: Prisma.TransactionClient,
  options: { includeAvatar?: boolean } = {}
): Promise<FaceMatchCandidate | null> {
  const client = tx ?? prisma
  const currentModelVersion = env.FACE_AUTH_MODEL_VERSION
  const avatar = Prisma.raw(options.includeAvatar === false ? 'NULL::text' : 'e.avatar_url')

  const rows: Array<{
    employee_id: string
    employee_code: string
    full_name: string
    avatar_url: string | null
    status: string
    embedding_type: string
    similarity: number
  }> = await client.$queryRaw`
    SELECT
      f.employee_id,
      e.employee_code, e.full_name, ${avatar} AS avatar_url, e.status,
      f.embedding_type,
      (1 - (f.embedding <=> ${vecLiteral}::vector))::float AS similarity
    FROM face_embeddings f
    JOIN employees e ON e.id = f.employee_id
    WHERE f.is_active = true
      AND f.embedding IS NOT NULL
      AND f.model_version = ${currentModelVersion}
      AND f.embedding_type = 'CENTROID'
      AND e.status = 'ACTIVE'
    ORDER BY f.embedding <=> ${vecLiteral}::vector ASC
    LIMIT 1;
  `
  if (!rows || rows.length === 0) return null
  const best = rows[0]
  if (best.status !== 'ACTIVE') return null
  return {
    emp_id: best.employee_id,
    employee_code: best.employee_code,
    full_name: best.full_name,
    avatar_url: best.avatar_url ?? null,
    embedding_type: best.embedding_type,
    similarity: best.similarity,
  }
}

/**
 * Public Contract: Xóa dữ liệu sinh trắc học khi xóa nhân viên (hỗ trợ transaction)
 */
export async function deleteBiometricsForEmployee(
  employeeId: string,
  tx?: Prisma.TransactionClient
) {
  const client = tx ?? prisma
  return client.face_embeddings.deleteMany({
    where: { employee_id: employeeId },
  })
}

