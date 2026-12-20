import { piUpdateAdmin, piUpdateDevice } from './modules/devices/pi-update.routes.js';
import { deviceEventRouter, eventHistoryRouter } from './modules/devices/device-events.routes.js';
import { Router } from 'express';
import { operationRouter } from './modules/operations/index.js';
import { authRouter } from './modules/auth/index.js';
import { employeeRouter, departmentRouter, positionRouter } from './modules/employees/index.js';
import { attendanceRouter, notificationRouter, deviceAttendanceRouter } from './modules/attendance/index.js';
import { biometricRouter, fingerprintDeviceRouter } from './modules/biometrics/index.js';
import { deviceRouter } from './modules/devices/index.js';
import { payrollRouter } from './modules/payroll/index.js';
import { shiftRouter } from './modules/shifts/index.js';
import { auditRouter } from './modules/audit-logs/index.js';
import { reportsRouter } from './modules/reports/index.js';
import { dashboardRouter } from './modules/dashboard/index.js';
import { assistantRouter } from './modules/assistant/index.js';
import { telemetryRouter } from './modules/telemetry/telemetry.routes.js';

export const apiRouter = Router();
apiRouter.use('/operations', operationRouter);

// Modular Feature-based API Routers
apiRouter.use('/auth', authRouter);
apiRouter.use('/employees', employeeRouter);
apiRouter.use('/departments', departmentRouter);
apiRouter.use('/positions', positionRouter);
apiRouter.use('/attendance', attendanceRouter);
apiRouter.use('/biometrics', biometricRouter);
apiRouter.use('/devices/:id/fingerprint', fingerprintDeviceRouter);
apiRouter.use('/devices/:id/attendance', deviceAttendanceRouter);
apiRouter.use('/devices/:id/events', deviceEventRouter);
apiRouter.use('/event-history', eventHistoryRouter);
apiRouter.use('/devices/:id/pi-update', piUpdateDevice);
apiRouter.use('/pi-updates', piUpdateAdmin);
apiRouter.use('/devices', deviceRouter);
apiRouter.use('/payroll', payrollRouter);
apiRouter.use('/shifts', shiftRouter);
apiRouter.use('/audit-logs', auditRouter);
apiRouter.use('/notifications', notificationRouter);
apiRouter.use('/reports', reportsRouter);
apiRouter.use('/dashboard', dashboardRouter);
apiRouter.use('/assistant', assistantRouter);
apiRouter.use('/telemetry', telemetryRouter);


