export const THEME_STORAGE_KEY = 'sheetconnect:color-theme';
export const SYSTEM_THEME_QUERY = '(prefers-color-scheme: dark)';
export const LIGHT_THEME_CHROME = '#f6f8f7';
export const DARK_THEME_CHROME = '#131b17';

export type ThemePreference = 'system' | 'light' | 'dark';

export const initializeColorTheme = `(() => {
  let preference = 'system';
  try {
    const saved = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    if (saved === 'light' || saved === 'dark') preference = saved;
  } catch {}
  const root = document.documentElement;
  root.dataset.themePreference = preference;
  const dark = preference === 'dark' ||
    (preference === 'system' && matchMedia(${JSON.stringify(SYSTEM_THEME_QUERY)}).matches);
  root.classList.toggle('dark-mode', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
    dark ? '${DARK_THEME_CHROME}' : '${LIGHT_THEME_CHROME}');
})();`;
