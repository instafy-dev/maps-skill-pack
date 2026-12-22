// Shared by the site validator and the renderer. Only the place card can initiate
// image loads. Credits, venue galleries and review destinations use public HTTPS links.
export const MAX_PHOTOS = 8;
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
function https(value) {
  if (!text(value, 2048) || !/^https:\/\//.test(value)) return false;
  try {
    const link = new URL(value);
    return !link.username && !link.password;
  } catch { return false; }
}

export function validPhoto(p) {
  return text(p?.alt, 300) && text(p.credit, 180) && https(p.page) &&
    (https(p.url) || (text(p.url, 512) && /^(?:assets|data)\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|avif)$/i.test(p.url)));
}

export function placeMedia(p) {
  const gallery = Array.isArray(p.gallery) ? p.gallery.slice(0, MAX_PHOTOS) : [
    { url: p.image, alt: p.name, credit: p.image_credit, page: p.image_page },
  ];
  const reviews = https(p.reviews_url) && text(p.reviews_source, 48) ? { url: p.reviews_url, source: p.reviews_source } : null;
  const photos = gallery.filter((photo, i) => validPhoto(photo) && gallery.findIndex(other => other?.url === photo.url) === i);
  return { photos, reviews, galleryUrl: https(p.gallery_url) ? p.gallery_url : null };
}
