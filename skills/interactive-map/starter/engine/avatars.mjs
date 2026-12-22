// Local X is right, Y is the direction of travel and Z is up. Limbs meet
// at two-link joints. Animate from measured travel, never wall time alone.
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (v, s) => v.map(n => n * s);
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = v => mul(v, 1 / (Math.hypot(...v) || 1));
const X = [1, 0, 0],
  Y = [0, 1, 0],
  Z = [0, 0, 1],
  world = [X, Y, Z];
const ink = '#142640',
  shell = '#263d58',
  black = '#0c192e',
  silver = '#d3ecf8',
  white = '#ffffff';

function joint(a, b, bend, upper, lower) {
  const axis = sub(b, a),
    d = Math.hypot(...axis),
    u = unit(axis);
  const forward = unit(cross(cross(u, bend), u));
  const len = (upper * upper - lower * lower + d * d) / (2 * d);
  const arc = Math.sqrt(Math.max(0, upper * upper - len * len));
  return add(add(a, mul(u, len)), mul(forward, arc));
}

export function avatar(part, { coat, trim, lid }, activity, metres, lean) {
  const board = activity === 'snowboard',
    winter = board || activity === 'ski';
  const bike = activity === 'bike',
    run = activity === 'run',
    hike = activity === 'hike';
  const phase = metres * 2 * Math.PI / (bike ? 4.7 : run ? 2.12 : 1.53);
  const swing = winter ? lean * 1.5 : Math.sin(phase);
  const flex = .26 + Math.abs(lean);
  function solid(p, [x, y, z], color, round = .68, gloss = .02, [i, j, k] = world) {
    part(p, mul(i, x), mul(j, y), mul(k, z), color, round, gloss);
  }
  function link(a, b, r, color, round = .62, gloss = .04) {
    const v = sub(b, a),
      k = unit(v);
    const i = unit(cross(Math.abs(k[1]) < .9 ? Y : Z, k)),
      j = cross(k, i);
    solid(mul(add(a, b), .5), [r, r, Math.hypot(...v) / 2 + r * .44], color, round, gloss, [i, j, k]);
  }
  function local(o, basis) {
    const [i, j, k] = basis;
    const pos = (x, y, z) => add(o, add(mul(i, x), add(mul(j, y), mul(k, z))));
    return {
      point: pos,
      box: (x, y, z, size, color, round, gloss) => solid(pos(x, y, z), size, color, round, gloss, basis)
    };
  }
  solid([.13, -.14, -.024], [.57, .82, .016], '#335682', 1, -.20);
  if (activity === 'drive') {
    // A compact hatchback with separate tyres, wheel hubs, glazing and lamps.
    solid([0, 0, 0], [.57, 1.08, .015], ink, 1, -.35);
    solid([0, 0, .24], [.466, .995, .153], ink, .41);
    solid([0, 0, .36], [.481, .998, .184], coat, .39, .45);
    solid([0, -.077, .56], [.426, .641, .245], shell, .57, .67);
    solid([0, -.11, .769], [.377, .443, .068], coat, .48, .52);
    solid([0, -.54, .742], [.408, .06, .035], trim, .47);
    solid([0, -.979, .337], [.136, .032, .054], silver, .3);
    for (const s of [-1, 1]) {
      for (const y of [-.61, .61]) {
        solid([s * .435, y, .185], [.079, .178, .178], black, .69);
        solid([s * .512, y, .185], [.008, .109, .109], silver);
      }
      solid([s * .295, -.951, .433], [.138, .046, .048], '#ff4c34', .42, .34);
      solid([s * .327, .947, .445], [.114, .042, .043], white, .53, .45);
      solid([s * .476, .324, .533], [.072, .09, .04], trim, .6);
      link([s * .388, -.477, .71], [s * .451, -.589, .397], .04, coat);
      link([s * .396, .225, .723], [s * .438, .421, .45], .033, coat);
    }
    return;
  }
  const edge = board ? lean * .89 : 0;
  const rail = [Math.cos(edge), 0, -Math.sin(edge)],
    normal = cross(rail, Y);
  const raise = .23 * Math.abs(Math.sin(edge));
  if (board) {
    const deck = local([0, 0, raise], [rail, Y, normal]);
    solid([0, -.013, 0], [.348, 1.08, .007], ink, 1, -.38);
    deck.box(0, 0, .048, [.235, .89, .036], black, .39, .2);
    deck.box(0, 0, .075, [.228, .88, .023], trim, .39, .25);
    for (const s of [-1, 1]) {
      const tip = [rail, add(mul(Y, .921), mul(normal, s * .39)), add(mul(Y, -s * .39), mul(normal, .921))];
      solid(deck.point(0, s * .931, .095), [.235, .207, .04], black, .77, .1, tip);
      solid(deck.point(0, s * .919, .124), [.223, .21, .025], lid, .72, .26, tip);
      deck.box(0, s * .669, .098, [.224, .073, .011], lid, .35);
    }
  } else if (bike) {
    // 3D tyre rings, sloping top tube, fork and drop stem.
    for (const s of [-1, 1]) {
      const hub = [0, s * .556, .36];
      const rim = i => [0, hub[1] + .326 * Math.cos(i * Math.PI / 8), hub[2] + .326 * Math.sin(i * Math.PI / 8)];
      for (let i = 0; i < 16; i++) {
        link(rim(i), rim(i + 1), .039, black);
        if (i % 4 === 0) link(hub, rim(i + phase), .009, silver);
      }
      link(hub, [0, -.06, .315], .039, trim);
      link(hub, [0, s * .296, .855], .046, coat);
      link([0, -.06, .315], [0, s * .296, .855], .035, coat);
    }
    link([0, -.29, .762], [0, .32, .852], .041, lid);
    link([0, .288, .84], [0, .469, 1.02], .041, shell);
    link([-.33, .469, 1.02], [.33, .469, 1.02], .036, black);
    solid([0, -.234, .889], [.16, .155, .05], black);
  }
  const hips = board ? [lean * .61 - .109, .012, raise + .855 - .17 * flex] :
    bike ? [lean * .6, -.219, 1] :
    winter ? [lean * .67, -.143, .915 - .13 * flex - .08 * lean * lean] :
    run ? [lean * .3, 0, .865 + .067 * swing * swing] :
    [lean * .28, 0, .896 + .03 * Math.abs(swing)];
  const twist = board ? 1.14 + .15 * swing : run ? -.14 * swing : 0;
  const chest = [Math.sin(twist), Math.cos(twist), 0];
  const up = unit([lean * .52, board ? .15 : bike ? .96 : winter ? .45 : run ? .28 : hike ? .19 : .06, 1]);
  const side = unit(cross(chest, up));
  const {
    box,
    point
  } = local(hips, [side, cross(up, side), up]);
  box(0, 0, .01, [.247, .167, .158], ink);
  box(0, 0, .31, [.266, .195, .34], coat, .75);
  box(0, 0, .08, [.278, .206, .067], trim);
  box(0, 0, .185, [.283, .21, .115], coat, .65);
  box(0, 0, .519, [.303, .215, .145], coat, .77);
  box(0, .209, .352, [.012, .013, .26], trim, .3);
  box(0, -.076, .65, [.268, .213, .123], trim);
  box(0, .027, .69, [.204, .174, .132], ink);
  if (winter || hike) {
    box(0, -.242, .366, [.19, .128, .273], black, .56);
    box(0, -.271, .365, [.175, .113, .251], shell, .57);
    box(0, -.36, .293, [.146, .053, .111], ink, .52);
    box(0, -.41, .335, [.105, .009, .019], lid, .42, .3);
    for (const s of [-1, 1]) box(.184 * s, .054, .555, [.032, .175, .1], ink);
  } else if (run) {
    // Contrast side panels and a reflective strip on the running vest.
    for (const s of [-1, 1]) box(s * .195, -.151, .367, [.033, .027, .182], trim);
    box(0, -.218, .491, [.159, .013, .04], white, .48);
  } else box(0, -.194, .47, [.17, .017, .024], white, .51);
  for (const s of [-1, 1]) {
    let foot;
    if (board) {
      const angle = s < 0 ? .36 : -.18,
        toe = add(mul(rail, Math.cos(angle)), mul(Y, Math.sin(angle)));
      foot = local([-.033, -s * .341, raise], [cross(toe, normal), toe, normal]);
      foot.box(0, .014, .134, [.139, .2, .043], black, .49);
    } else if (winter) {
      foot = local([s * .19, -s * lean * .135, 0], world);
      foot.box(0, .048, .045, [.079, .975, .032], black, .36, .15);
      foot.box(0, .04, .074, [.072, .964, .014], trim, .34, .35);
      foot.box(0, -.768, .089, [.071, .124, .01], lid, .33, .2);
      foot.box(0, .691, .089, [.052, .278, .011], white, .35);
      const tip = [X, [0, .906, .423], [0, -.423, .906]];
      solid(foot.point(0, 1.09, .093), [.082, .161, .035], black, .6, .15, tip);
      solid(foot.point(0, 1.088, .124), [.076, .15, .018], lid, .56, .2, tip);
    } else if (bike) {
      foot = local([s * .144, -.1 + s * .163 * swing, .204 + s * .163 * Math.cos(phase)], world);
      link([0, -.06, .315], foot.point(0, 0, .095), .027, ink);
    } else if (run) {
      // Feet pass under the hips on stance. On recovery the heel lifts
      // behind the knee and the toe points down before the next landing.
      const step = s * swing, recovery = Math.max(0, s * Math.cos(phase));
      const lift = .08 * step * step + .28 * recovery * (1 - .5 * step) + .09 * Math.max(0, -step);
      const tilt = .8 * recovery + .28 * Math.max(0, -step);
      const toe = [0, Math.cos(tilt), -Math.sin(tilt)];
      foot = local([s * .128, .417 * step, lift - .088], [X, toe, cross(X, toe)]);
      foot.box(0, .044, .111, [.105, .225, .023], lid, .48);
    } else {
      foot = local([s * .145, s * swing * .317, -.087 + .151 * Math.max(0, s * Math.cos(phase))], world);
    }
    foot.box(0, .04, .171, [.102, .224, .069], black, .55);
    foot.box(0, .049, .21, [.099, .19, .075], winter ? silver : trim, .66, .23);
    if (winter || hike) foot.box(0, 0, .287, [.107, .127, .129], trim, .55, .3);
    const ankle = foot.point(0, .021, winter ? .303 : .216),
      hip = point(s * .148, 0, 0);
    const knee = joint(hip, ankle, board ? [1, -s * .31, .07] : [lean * .44, 1, .08], .467, .42);
    link(ankle, knee, run ? .081 : .108, shell);
    if (run) link(ankle, add(ankle, mul(sub(knee, ankle), .3)), .085, white);
    link(hip, knee, .124, ink, .76);
    solid(knee, [.116, .123, .119], shell, .78);
    const shoulder = point(.251 * s, .018, .533);
    const hand = board ? point(s * .802, .147 - s * .204, .153 - s * .112 + s * .17 * lean) :
      bike ? [s * .287, .469, 1.037] :
      winter ? point(s * .54, .36 + s * swing * .086, .174 + s * lean * .19) :
      run ? point(s * .347, .14 - s * swing * .35, .29 - s * swing * .186) :
      point(s * .364, -s * swing * .32 + .085, hike ? .156 :
      .009);
    const elbow = joint(shoulder, hand, board ? [-1, -s * .41, -.43] : [s * .85, -1, -.8], .343, .334);
    link(shoulder, elbow, run ? .091 : .116, coat, .8);
    link(elbow, hand, run ? .078 : .106, run ? trim : coat, .68);
    solid(shoulder, [.128, .134, .137], coat, .9);
    if (activity === 'ski' || hike) {
      const poleEnd = [hand[0] + s * .158, hand[1] - (hike ? .34 : .814), .056];
      link(hand, poleEnd, .021, shell, .5, .5);
      if (winter) solid(add(poleEnd, [0, .06, .077]), [.074, .057, .024], ink, .77);
    }
    solid(hand, [.099, .109, .111], run ? '#cb895f' : ink, .83);
  }
  const forward = unit([lean * .38 + (board ? .23 : 0), 1, -.005]),
    right = unit(cross(forward, [-lean * .2, 0, 1]));
  const head = local(point(0, .057, .901), [right, forward, cross(right, forward)]);
  head.box(0, .014, -.074, [.259, .268, .227], winter ? ink : '#cb895f', .88);
  head.box(0, .013, .05, [.309, .323, .284], lid, .91, .35);
  if (winter) {
    head.box(0, 0, -.048, [.318, .34, .065], black, .84);
    head.box(0, .196, -.042, [.326, .203, .157], black, .77);
    head.box(0, .22, -.035, [.311, .199, .126], '#05bad3', .79, 1);
  } else {
    if (!bike) head.box(0, .263, .011, [.27, .144, .036], lid, .53, .25);
    for (const s of [-1, 1]) head.box(.112 * s, .247, -.115, [.029, .026, .046], black);
  }
  for (const s of [-1, 1]) head.box(s * .085, 0, .317, [.021, .08, .008], trim, .76);
}
