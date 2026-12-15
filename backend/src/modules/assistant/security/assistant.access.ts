export function canReadManagementData(role: string): boolean {
  return role === 'ADMIN' || role === 'MANAGER';
}

export function canReadPersonalData(role: string): boolean {
  return role === 'EMPLOYEE' || canReadManagementData(role);
}

export function canReadDevices(role: string): boolean {
  return role === 'ADMIN';
}
