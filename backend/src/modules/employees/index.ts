/**
 * Employee Module Public API (Facade)
 * Quy định các hàm, permissions và router được phép sử dụng từ bên ngoài.
 */
export * from './employee.service.js'
export * from './records/employee.permission.js'
export * from './employee.dto.js'
export * from './records/employee.model.js'
export { employeeRouter } from './employee.routes.js'
export { departmentRouter } from './departments/department.routes.js'
export { positionRouter } from './positions/position.routes.js'
export { executeAccountEmail } from './employee.jobs.js'
