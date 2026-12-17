/** Determine whether the browser-facing request used HTTPS, including proxies. */
export function isRequestSecure(request: Request): boolean {
  const forwardedProtocol = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    .trim()
    .toLowerCase();

  if (forwardedProtocol) {
    return forwardedProtocol === 'https';
  }

  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}
