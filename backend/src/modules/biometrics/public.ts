/**
 * Biometrics Module Public Contract
 */
export { faceEnrollmentSummarySelect, hasActiveFaceEnrollment } from './face/face-enrollment-status.js'
export { hasFaceLoginTemplate, findActiveFaceLoginTemplateEmployeeIds } from './face/face-login.repository.js'
export {
  deleteBiometricsForEmployee,
  findBestFaceMatch,
  type FaceMatchCandidate,
} from './face/biometric.service.js'
