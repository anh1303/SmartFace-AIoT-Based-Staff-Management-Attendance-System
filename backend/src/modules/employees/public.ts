export { isEmployeeManager, getEmployeeScope, getManagedEmployeeIds, assertCanAccessEmployeeDetail, assertCanManageEmployee, resolveManagedEmployee, assertCannotModifySelfControlData, assertCannotModifyOtherManager, type EmployeeActor, type ManagedEmployeeTarget } from './records/employee.permission.js'
export { monthlyHourlyRate, sourceHourlyRate } from './records/employee.wage.js'
export {
  findEmployeeByIdOrCode,
  findScopedEmployeeProfiles,
  findScopedEmployeeContact,
  findEmployeesByIds,
  findEmployeesRoomMetadata,
  findActiveEmployees,
  findActiveEmployeeIds,
  findEmployeeByUserId,
  findEmployeeByEmail,
  findEmployeeByIdOrUserId,
  countActiveEmployees,
  countScopedEmployees,
  createEmployee,
  terminateEmployee,
  findEmployeesWithFilter,
  findEmployeeWageProfile,
  findEmployeeWithRelations,
  updateEmployeePersonalDetails,
  findDepartmentByIdOrCode,
  findPositionByName,
} from './records/employee.queries.js'
export { generateUniqueEmployeeCode } from './records/employee.code.js'
export { buildIdOrCodeWhere } from './records/employee.model.js'
export { setFingerprintEnrolledStatus } from './employee.service.js'

export { getEmployeesForReporting, getActiveDepartmentsForReporting } from './records/employees.report-queries.js'
export { readScopedEmployeeDetailPage } from './records/employee.detail-pages.js'
