import { apiFetch } from '../../../api/client';
import { submitAndWait } from '../../operations';

export async function enrollFaceJobApi(employeeId: string, images: string[]) {
  return submitAndWait(`/api/biometrics/${employeeId}/enroll-jobs`, { images });
}

export interface BiometricSample {
  id: string;
  employee_id: string;
  model_version: string;
  sample_tag: string | null;
  quality_score: number | null;
  is_active: boolean;
  created_at: string;
}

export interface BiometricResponse {
  employeeId: string;
  sampleCount: number;
  samples: BiometricSample[];
}

export interface EnrollFaceResult {
  status: string;
  employee_id: string;
  employee_code: string;
  total_images: number;
  detected_faces: number;
  n_samples_used: number;
  n_outliers_removed: number;
  extraction_rate: number;
  valid_rate?: number;
  message?: string;
  warnings?: string[];
}

/**
 * Xóa toàn bộ dữ liệu sinh trắc học khuôn mặt của nhân viên
 */
export async function deleteEmployeeBiometricsApi(employeeId: string) {
  const res = await apiFetch(`/api/biometrics/${employeeId}`, {
    method: 'DELETE',
  });
  return res.data;
}
