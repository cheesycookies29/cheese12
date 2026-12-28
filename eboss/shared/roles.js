// Account types. Shared by the server (enforcement) and the browser (hiding screens).
export const ROLES = {
  applicant: { label: 'Business owner', permissions: [] },
  bplo: { label: 'BPLO officer', office: 'bplo', permissions: ['apps.view', 'apps.accept', 'apps.extend', 'inspections.view', 'inspections.assign', 'permits.view', 'permits.status', 'dashboard', 'reports'] },
  reviewer: { label: 'Office reviewer', permissions: ['apps.view', 'apps.review', 'inspections.view', 'inspections.assign'] },
  inspector: { label: 'Inspector', permissions: ['inspections.view', 'inspections.record'] },
  assessor: { label: 'Assessor', office: 'treasury', permissions: ['apps.view', 'apps.assess'] },
  treasury: { label: 'Treasury cashier', office: 'treasury', permissions: ['apps.view', 'apps.collect', 'collections', 'reports'] },
  mayor: { label: 'Municipal Mayor', office: 'mayor', permissions: ['apps.view', 'apps.approve', 'permits.view', 'dashboard', 'reports'] },
  admin: { label: 'Administrator', permissions: ['apps.view', 'inspections.view', 'permits.view', 'permits.status', 'dashboard', 'reports', 'collections', 'settings', 'users', 'audit'] },
};
export const can = (user, permission) => Boolean(user && ROLES[user.role]?.permissions.includes(permission));
export const isStaff = (user) => Boolean(user && user.role !== 'applicant');
