// Accept the current panorama export prefix. Ordinary map exports also use pb=.
export function streetViewSrc(raw) {
  return typeof raw === 'string' && raw.length <= 2048 &&
    /^https:\/\/www\.google\.com\/maps\/embed\?pb=!4v\d+!6m8!1m7!1s[A-Za-z0-9._!%~-]+$/.test(raw) ? raw : null;
}
