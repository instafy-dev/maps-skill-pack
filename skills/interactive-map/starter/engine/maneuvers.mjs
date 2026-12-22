// The CLI, local preview and live reroutes share one small subset of OSRM RouteStep.
// Each instruction is attached to a vertex, never to the nearest street on a loop.
import { routeMetres, validRoutePoint } from './walk-progress.mjs';

const types = new Set(['turn', 'continue', 'end of road', 'fork', 'merge', 'on ramp', 'off ramp',
  'roundabout', 'rotary', 'roundabout turn', 'exit roundabout', 'exit rotary', 'arrive']);
const directions = new Set(['uturn', 'straight', 'left', 'right', 'slight left', 'slight right', 'sharp left', 'sharp right']);
const noTurn = new Set(['depart', 'new name', 'notification', 'use lane']);
const roundabout = type => type === 'roundabout' || type === 'rotary';
// OSRM GeoJSON and saved route coordinates have six decimal places.
const same = (a, b) => a && b && Math.abs(a[0] - b[0]) <= 0.0000005 && Math.abs(a[1] - b[1]) <= 0.0000005;

function compact(input, name) {
  const { type, modifier, exit } = input;
  if (type === 'arrive') return { type, modifier: 'straight' };
  if (!types.has(type) || !directions.has(modifier)) return null;
  const turn = { type, modifier };
  if (roundabout(type) && exit != null) {
    if (!Number.isSafeInteger(exit) || exit < 1) return null;
    turn.exit = exit;
  }
  if (typeof name === 'string' && !/[<>\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    const street = name.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 120);
    if (street) turn.street = street;
  }
  return turn;
}

// Missing or inconsistent step data should never prevent the route itself from loading.
export function routeManeuvers(route) {
  const line = route?.geometry?.coordinates, legs = route?.legs;
  if (route?.geometry?.type !== 'LineString' || !Array.isArray(line) || line.length < 2 || !line.every(validRoutePoint) ||
      !Array.isArray(legs) || !legs.length) return [];
  // Match step geometry in travel order. Consecutive steps and via points share
  // a boundary. The last arrive is the finish, earlier ones belong to the plan.
  const anchors = [];
  function add(p) {
    if (!same(anchors.at(-1)?.point, p)) anchors.push({ point: p });
    return anchors.at(-1);
  }
  for (const [legIndex, leg] of legs.entries()) {
    const steps = leg?.steps;
    if (!Array.isArray(steps) || steps[0]?.maneuver?.type !== 'depart' || steps.at(-1)?.maneuver?.type !== 'arrive') return [];
    for (const [i, step] of steps.entries()) {
      const m = step?.maneuver;
      if (!validRoutePoint(m?.location) || (m.type === 'depart' && i !== 0) || (m.type === 'arrive' && i !== steps.length - 1)) return [];
      if (i === 0 && legIndex && !same(anchors.at(-1).point, m.location)) return [];
      const anchor = add(m.location);
      if (!noTurn.has(m.type) && (m.type !== 'arrive' || legIndex === legs.length - 1)) {
        const turn = compact(m, step.name || step.ref);
        if (!turn || anchor.turn) return [];
        anchor.turn = turn;
      }
      if (step.geometry != null) {
        const shape = step.geometry.coordinates;
        const to = m.type === 'arrive' ? m.location : steps[i + 1]?.maneuver?.location;
        if (step.geometry.type !== 'LineString' || !Array.isArray(shape) || !shape.every(validRoutePoint) ||
            !same(shape[0], m.location) || !same(shape.at(-1), to)) return [];
        for (const p of shape) add(p);
      }
    }
  }
  if (!same(anchors[0].point, line[0]) || !same(anchors.at(-1).point, line.at(-1))) return [];
  // A response without detailed step shapes can still be useful, but only
  // when matching from both ends puts every turn at the same occurrence.
  let i = 0;
  for (const anchor of anchors) {
    while (i < line.length && !same(anchor.point, line[i])) i++;
    if (i === line.length) return [];
    anchor.index = i++;
  }
  i = line.length - 1;
  for (let k = anchors.length - 1; k >= 0; k--) {
    const anchor = anchors[k];
    while (i >= 0 && !same(anchor.point, line[i])) i--;
    if (anchor.turn && anchor.index !== i) {
      // Repeated coordinates at a waypoint represent one position.
      for (let j = anchor.index; j < i; j++) if (!same(line[j], line[i])) return [];
    }
    i--;
  }
  anchors.at(-1).index = line.length - 1;
  return anchors.filter(a => a.turn).map(a => ({ index: a.index, ...a.turn }));
}

function instruction({ type, modifier, exit }) {
  if (type === 'arrive') return 'Destination ahead';
  if (roundabout(type)) return exit ? 'Take exit ' + exit : 'Enter the roundabout';
  if (type === 'exit roundabout' || type === 'exit rotary') return 'Exit the roundabout';
  if (modifier === 'uturn') return 'Make a U-turn';
  const side = modifier.split(' ').at(-1);
  if (type === 'merge') return side === 'straight' ? 'Merge' : 'Merge ' + side;
  if (type === 'fork' && side !== 'straight') return 'Keep ' + side;
  if (type === 'on ramp' || type === 'off ramp') return 'Take the ramp' + (side === 'straight' ? '' : ' on the ' + side);
  if (modifier === 'straight') return 'Continue straight';
  if (modifier.startsWith('slight ')) return 'Bear ' + side;
  if (modifier.startsWith('sharp ')) return 'Turn sharply ' + side;
  return 'Turn ' + side;
}

const unknown = () => null;
// The same lookup works when a preview seeks backwards and when GPS recovers.
// Only query it with a reliable matched distance along this specific line.
export function createManeuvers(line, maneuvers) {
  if (!Array.isArray(maneuvers) || !maneuvers.length) return unknown;
  const metres = routeMetres(line);
  if (!metres || maneuvers.length > metres.length) return unknown;
  const cues = [];
  for (const m of maneuvers) {
    if (!Number.isInteger(m?.index) || m.index < 0 || m.index >= metres.length) return unknown;
    const at = metres[m.index], turn = compact(m, m.street);
    if (!turn || at <= (cues.at(-1)?.at ?? 0) || (turn.type === 'arrive') !== (m.index === metres.length - 1)) return unknown;
    cues.push({ street: '', ...turn, index: m.index, at, instruction: instruction(turn) });
  }
  return along => {
    if (!Number.isFinite(along) || along < 0) return null;
    const cue = cues.find(c => c.at >= along);
    return cue ? { ...cue, distance: cue.at - along } : null;
  };
}
