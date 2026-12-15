/**
 * spermWhaleTraffic — one sperm whale at a time.
 *
 * The dive past the view (SpermWhale) and the fight with a giant squid
 * (GiantSquid) draw the same animal and share its stroke uniforms, so
 * each marks itself busy while it runs and neither starts while the other
 * is out.
 */
export const spermWhaleTraffic = { dive: false, encounter: false };
