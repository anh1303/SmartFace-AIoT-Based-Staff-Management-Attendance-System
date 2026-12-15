/**
 * Biometrics Module Public API (Facade)
 */
export * from './face/biometric.service.js'
export { biometricRouter } from './face/biometric.routes.js'
export { fingerprintDeviceRouter } from './fingerprints/fingerprint.routes.js'
export { initializeFingerprintGateway } from './fingerprints/fingerprint.gateway.js'
export { executeEnrollment } from './face/biometric.jobs.js'
