export const DEFAULT_APP_NAME = 'SheetConnect';

export function getAppName(): string {
  const configuredName = process.env.APP_NAME?.trim();
  return configuredName || DEFAULT_APP_NAME;
}

export function getAppDescription(appName = getAppName()): string {
  return `${appName} is a workflow-first workspace for tables, forms, tasks, and team operations.`;
}
