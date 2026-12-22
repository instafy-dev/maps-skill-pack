// Credited place photos are separate from the dated approach and Street View.
import { h, clamp } from './util.js';

const link = (cls, href, label) => h('a.' + cls, { href, target: '_blank', rel: 'noopener noreferrer' }, label);
const credit = p => link('uw-gallery-credit', p.page, p.credit);
const picture = p => h('img', { alt: p.alt, decoding: 'async', loading: 'lazy', referrerpolicy: 'no-referrer', src: p.url });
const step = e => e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;

export function placeGallery(ui, title, { photos, reviews, galleryUrl }) {
  const box = h('div.uw-place-media');
  const meta = h('div.uw-gallery-meta');
  if (reviews) meta.append(link('uw-reviews', reviews.url, reviews.source + ' reviews ↗'));
  function showVenueLink() {
    if (galleryUrl) meta.prepend(link('uw-venue-photos', galleryUrl, 'Venue photos ↗'));
  }
  if (photos.length) {
    const track = h('div.uw-gallery-track');
    const gallery = h('div.uw-gallery', { role: 'group', 'aria-label': 'Photos of ' + title }, track);
    const shared = photos.every(p => p.page === photos[0].page && p.credit === photos[0].credit);
    if (shared) meta.prepend(link('uw-gallery-credit', photos[0].page, (photos.length === 1 ? 'Photo' : 'Photos') + ' · ' + photos[0].credit));
    const items = new Map();
    for (const p of photos) {
      const img = picture(p);
      const thumb = h('button.uw-gallery-open', { type: 'button', 'aria-label': 'Open photo · ' + p.alt,
        'aria-haspopup': 'dialog', onClick: () => openGallery(ui, title, [...items.values()], thumb, p) }, img);
      const figure = h('figure', thumb, shared ? null : credit(p));
      items.set(thumb, p);
      img.onerror = () => {
        items.delete(thumb);
        figure.remove();
        if (!items.size) {
          gallery.remove();
          meta.querySelector('.uw-gallery-credit')?.remove();
          showVenueLink();
          if (!meta.childElementCount) box.remove();
        }
      };
      track.append(figure);
    }
    track.onkeydown = e => {
      if (!step(e) || !items.has(e.target)) return;
      e.preventDefault();
      const buttons = [...items.keys()];
      buttons[buttons.indexOf(e.target) + step(e)]?.focus();
    };
    box.append(gallery);
  } else showVenueLink();
  box.append(meta);
  return box;
}

function openGallery(ui, name, photos, opener, selected) {
  const track = h('div.uw-gallery-slides');
  const count = h('span.uw-gallery-count', { 'aria-live': 'polite' });
  const caption = h('div.uw-gallery-caption');
  let active = -1;
  for (const p of photos) {
    const img = picture(p);
    const slide = h('div', img);
    img.onerror = () => slide.replaceChildren('Photo unavailable');
    track.append(slide);
  }
  function go(target) {
    const index = clamp(target, 0, photos.length - 1);
    track.scrollLeft = index * track.clientWidth;
    show(index);
  }
  const arrow = (label, icon, delta) => h('button.uw-iconbtn', { type: 'button', 'aria-label': label,
    onClick: () => go(active + delta), hidden: photos.length < 2 }, h('span.uw-ico', { html: ui.icon(icon) }));
  const prev = arrow('Previous photo', 'prev', -1), next = arrow('Next photo', 'next', 1);
  function show(index) {
    if (active === index) return;
    active = index;
    const p = photos[index];
    count.textContent = (index + 1) + ' / ' + photos.length;
    caption.replaceChildren(h('span', p.alt), credit(p));
    prev.setAttribute('aria-disabled', String(!index));
    next.setAttribute('aria-disabled', String(index === photos.length - 1));
    for (const [i, slide] of [...track.children].entries()) slide.setAttribute('aria-hidden', String(i !== index));
  }
  const dialog = ui.openMedia({ cls: 'uw-gallery-view', title: 'Photos', name, opener, action: count,
    content: [track, h('div.uw-gallery-controls', prev, caption, next)], backLabel: 'Back to place' });
  if (!dialog) return;
  dialog.addEventListener('keydown', e => {
    if (step(e)) { e.preventDefault(); go(active + step(e)); }
  });
  // Native snapping keeps touch swipes responsive without intercepting pinch gestures.
  track.onscroll = () => {
    if (track.clientWidth) show(clamp(Math.round(track.scrollLeft / track.clientWidth), 0, photos.length - 1));
  };
  go(photos.indexOf(selected));
}
