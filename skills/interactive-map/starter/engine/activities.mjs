// A host may offer these choices in its own consent UI. The selected plan is a
// suggestion only. The site cannot join a group or start sharing for the viewer.
export const ACTIVITIES = { walk: 'Walking', run: 'Running', hike: 'Hiking', bike: 'Cycling', drive: 'Driving', ski: 'Skiing', snowboard: 'Snowboarding' };
export const isActivity = id => typeof id === 'string' && Object.hasOwn(ACTIVITIES, id);
