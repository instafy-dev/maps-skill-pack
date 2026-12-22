// Fixed, public scenes shared by a map author. Never derive an embed from the
// rider's position or allow arbitrary iframe markup, hosts or query parameters.
import { h } from './util.js';
import { streetViewSrc } from './street-view-src.mjs';

export class StreetView {
  constructor(ui) {
    this.ui = ui;
  }

  action(item, link, name = item?.name) {
    if (!item?.ref || link?.kind !== 'streetview') return null;
    const src = streetViewSrc(this.ui.ctx.config.links?.streetviewEmbeds?.[item.ref]);
    if (!src) return null;
    return { label: 'Street View', onClick: e => this.open(e.currentTarget, name, src, link) };
  }

  open(opener, name, src, link) {
    const external = h('a', { href: link.url, target: '_blank', rel: 'noopener noreferrer',
      'aria-label': 'Open in Google Maps', title: 'Open in Google Maps', onClick: () => link.onClick?.() },
      h('span', 'Google Maps'), '↗');
    // Keep Back and a working link outside Google's frame even if the browser
    // blocks it. A cross-origin load event cannot tell us whether imagery exists.
    const loading = h('span.uw-scene-loading', { role: 'status' }, 'Loading Google Street View…');
    const frame = h('iframe', { title: 'Google Street View', src, referrerpolicy: 'no-referrer',
      allow: "geolocation 'none'; camera 'none'; microphone 'none'",
      sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
      onLoad: () => loading.remove() });
    this.ui.openMedia({ cls: 'uw-street-view', title: 'Street View', name, opener, action: external,
      content: h('div.uw-scene-body', loading, frame), backLabel: 'Back to map' });
  }
}
