// Adapt Instafy's versioned data export to the map's public --uw-* overrides.
// Only the resulting CSS ships in a skill. No network, runtime dependency or code from a pack.
import fs from 'node:fs';

const pin = new URL('./instafy-tokens.json', import.meta.url);
const file = new URL('../skills/interactive-map/starter/engine/engine.css', import.meta.url);
const command = process.argv[2] || '--check';
if (!['--check', '--sync', '--compare'].includes(command)) throw new Error('Expected --check, --sync or --compare');
const tokens = JSON.parse(fs.readFileSync(command === '--check' ? pin : 0, 'utf8'));
if (tokens.version !== 1) throw new Error('Unsupported Instafy design token version');
const { base, light, dark } = tokens;

function render(t, indent) {
  const day = t === light;
  const values = {
    ...(day && {
      font: base.font, 'radius-sheet': base['r-card'], 'radius-panel': base['r-card'],
      'radius-box': base['r-row'], 'radius-btn': base['r-btn'], 'radius-input': base['r-row'],
      'tab-radius': base['r-btn'], 'tab-inset': base.s1, inset: base.s4, 'dialog-gutter': base.s4,
      'overlay-clear': base.s4, me: light.check,
    }),
    bg: t.surface, 'bg-solid': t.surface, card: t.float, 'map-bg': t.bg,
    fg: t.fg, fg2: t['fg-2'], muted: t.muted, line: t.line, line2: t['line-strong'],
    'panel-border': t.line, chip: t.selected, 'btn-bg': t['btn-bg'], 'btn-fg': t['btn-fg'],
    'search-fill': t.control, 'search-ring': t['line-strong'],
    accent: t.check, 'accent-fill': t.accent, 'accent-hover': t['accent-hover'], 'on-accent': t['on-accent'],
    link: t.link, focus: t.focus, 'focus-input': t['field-focus'],
    'sel-bg': t.selected, 'sel-fg': t.fg, 'sel-ring': t['line-strong'],
    'tab-on-bg': t['seg-on'], 'tab-on-fg': t.fg, 'tabs-fill': t['seg-bg'],
    'tab-on-shadow': `0 0 0 1px ${t['seg-on-line']}, ${t['shadow-card']}`,
    'switch-on': t.check, good: t.ok, check: t.ok, 'est-bg': t.selected, 'est-fg': t.muted,
    'winner-bg': t.selected, 'toast-bg': t['toast-bg'], 'toast-fg': t['toast-fg'], skel: t.skel,
    shadow: `0 0 0 1px var(--uw-panel-border), ${t['shadow-float']}` + (day ? '' : ', ' + t['shadow-card']),
  };
  return Object.entries(values).map(([name, value]) => {
    if (typeof value !== 'string' || !value || /[;{}<>\\]|url\s*\(|\/\*|undefined/i.test(value)) {
      throw new Error('Missing or invalid Instafy value for ' + name);
    }
    return `${indent}--uw-${name}: ${value.replace(/#[A-F0-9]{6}/g, hex => hex.toLowerCase())};`;
  }).join('\n');
}

const css = fs.readFileSync(file, 'utf8');
const blocks = { light: 0, dark: 0 };
const next = css.replace(/^( +)\/\* instafy-tokens:(light|dark) \*\/[\s\S]*?\/\* instafy-tokens:end \*\//gm,
  (_, indent, mode) => {
    blocks[mode]++;
    return `${indent}/* instafy-tokens:${mode} */\n${render(tokens[mode], indent)}\n${indent}/* instafy-tokens:end */`;
  });
if (blocks.light !== 1 || blocks.dark !== 2) throw new Error('Expected light, device dark and Studio dark token blocks in engine.css');
const data = JSON.stringify(tokens, null, 2) + '\n';
if (command === '--sync') {
  fs.writeFileSync(pin, data);
  fs.writeFileSync(file, next);
} else {
  if (data !== fs.readFileSync(pin, 'utf8')) throw new Error('Instafy token export changed. Sync and review the new preset.');
  if (css !== next) throw new Error('Generated Instafy styles are stale. Run the design token sync documented in README.md.');
}
