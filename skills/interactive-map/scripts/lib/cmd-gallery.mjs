// Search a public venue or landmark. The agent checks the subject before saving anything with set.
import { makeOut, parseArgs, UsageError, UserError, skipped } from './util.mjs';
import { openSite } from './site.mjs';
import { fetchJSON, readShared, writeShared } from './net.mjs';
import { pageText } from './cmd-cite.mjs';
import { validPhoto } from '../../starter/engine/place-media.mjs';

export const help = `gallery <dir> --query "Public place name and city" [--json]
  Find candidate photos on Wikimedia Commons, without editing the map. Only send public place names.
  Check the description and image for an exact match and confirm the licence. Write your own short alt.
  Keep url, credit and page on each selected photo. Use uw set to save them on the existing point.
  As a fallback, set gallery_url to the venue's own photo page when verified.`;

function mediaLink(value, hosts) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && hosts.includes(u.host) && !u.username && !u.password;
  } catch { return false; }
}

export function candidates(data) {
  if (data.error?.code === 'cirrussearch-too-busy-error') throw skipped('Wikimedia Commons search is busy. Keep the existing map.');
  if (data.error) throw new UserError('Wikimedia Commons: ' + (data.error.info || data.error.code));
  const results = [];
  const seen = new Set();
  for (const file of data.query?.pages ?? []) {
    const info = file.imageinfo?.[0], meta = info?.extmetadata;
    if (!meta || !['image/jpeg', 'image/png', 'image/webp'].includes(info.mime) ||
        !mediaLink(info.thumburl, ['thumb.wikimedia.org', 'upload.wikimedia.org']) ||
        !mediaLink(info.descriptionurl, ['commons.wikimedia.org']) || seen.has(info.thumburl)) continue;
    const field = key => pageText(meta[key]?.value ?? '').lines.join(' ');
    const artist = field('Attribution') || field('Artist'), licence = field('LicenseShortName');
    if (!artist || meta.Restrictions?.value?.trim() || !/^(?:CC0|Public domain|CC BY(?:-SA)? [1-4]\.0)$/i.test(licence)) continue;
    const title = file.title?.replace(/^File:/, '');
    const photo = { url: info.thumburl, credit: artist + ' · ' + licence, page: info.descriptionurl };
    if (!validPhoto({ ...photo, alt: title })) continue;
    seen.add(photo.url);
    results.push({ title, description: field('ImageDescription').slice(0, 360), ...photo });
  }
  return results;
}

export async function run(argv) {
  const args = parseArgs(argv, { query: 'string' }, { positionals: [1, 1], command: 'gallery' });
  const query = args.query?.trim();
  if (!query || query.length > 200) throw new UsageError('give --query "Public place name and city" (up to 200 characters)');
  openSite(args._[0]);
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.search = new URLSearchParams({
    action: 'query', generator: 'search', gsrnamespace: '6', gsrsearch: query + ' filetype:bitmap', gsrlimit: '6',
    prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '800',
    iiextmetadatafilter: 'Artist|Attribution|ImageDescription|LicenseShortName|Restrictions',
    format: 'json', formatversion: '2',
  });
  // Commons can return an API error with HTTP 200. Only keep successful searches.
  const key = [url.href];
  let photos = readShared('gallery', key, 864e5);
  if (!photos) {
    photos = candidates(await fetchJSON(url.href, { label: 'Wikimedia Commons', timeoutMs: 10000, retries: 0, cache: false }));
    writeShared('gallery', key, photos);
  }
  const note = photos.length ? 'Candidates only. Check the exact subject and licence, then write alt text. No map changes.'
    : "No suitable candidates. If verified, link the venue's own photo page with gallery_url.";
  makeOut(args).result({ ok: true, note, candidates: photos }, [note, ...photos.map(p => JSON.stringify(p))]);
}
