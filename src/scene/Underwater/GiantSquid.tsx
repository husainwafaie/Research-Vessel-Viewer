import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useOperationStore } from '@store/operation.store';
import { useSceneStore } from '@store/scene.store';
import { underwaterAudio } from '@lib/underwaterAudio';
import {
  DURATION,
  ESCAPE_AT,
  FIRST_DELAY,
  SHAKE,
  encounterAt,
  nextGap,
  planEncounter,
  type Encounter,
} from './squidEncounter';
import { spermWhaleGeometry, spermWhaleMaterial, spermWhaleUniforms } from './spermWhaleModel';
import { createSquidUniforms, giantSquidGeometry, giantSquidMaterial } from './giantSquidModel';
import { createInkMaterial, InkPool } from './inkCloud';
import { spermWhaleTraffic } from './spermWhaleTraffic';

/**
 * GiantSquid — now and then, deep in the dim water ahead, a sperm whale
 * drifts into view locked in a struggle with a giant squid: the squid's
 * arms spread over the whale's head, its long tentacles lashing. They roll
 * and twist; then the squid lets go in a burst of ink and jets off into
 * the dark, and the whale turns after it with a rapid buzz of clicks
 * (motion in squidEncounter.ts). Never while the other sperm whale is
 * diving past. Underwater only; vessel operations hold it.
 */

const rand = Math.random;
const STROKE_RATE = 0.16;
const INK_POOL = 420;
const INK_LIFE = 11;
const INK_SCALE = 2.6;
/** Clicks as it comes in, then the buzz of the chase. */
const CLICK_MIN = 0.55;
const CLICK_MAX = 1;
const BUZZ_RATE = 14;
const BUZZ_LENGTH = 3;
const HEARING = 120;

export function GiantSquid() {
  const isUnderwater = useSceneStore((s) => s.isSubmerged);
  if (!isUnderwater) return null;
  return <Encounter />;
}

function Encounter() {
  const squidUniforms = useMemo(() => createSquidUniforms(), []);
  const parts = useMemo(
    () => ({
      whaleGeometry: spermWhaleGeometry(),
      whaleMaterial: spermWhaleMaterial(),
      squidGeometry: giantSquidGeometry(),
      squidMaterial: giantSquidMaterial(squidUniforms),
      ink: new InkPool(INK_POOL, INK_LIFE, INK_SCALE),
      inkMaterial: createInkMaterial(),
    }),
    [squidUniforms],
  );
  useEffect(
    () => () => {
      for (const p of Object.values(parts)) p.dispose();
      spermWhaleTraffic.encounter = false;
    },
    [parts],
  );

  const whaleRef = useRef<THREE.Mesh>(null);
  const squidRef = useRef<THREE.Mesh>(null);
  const state = useRef({ enc: null as Encounter | null, t: 0, wait: FIRST_DELAY, nextClick: 0, inked: false });
  const operation = useOperationStore((s) => s.operation);
  useEffect(() => {
    state.current = { enc: null, t: 0, wait: FIRST_DELAY, nextClick: 0, inked: false };
    spermWhaleTraffic.encounter = false;
  }, [operation]);

  const forward = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, gl }, rawDelta) => {
    const whale = whaleRef.current;
    const squid = squidRef.current;
    if (!whale || !squid) return;
    const dt = Math.min(rawDelta, 0.1);
    parts.inkMaterial.uniforms.uScale.value = gl.domElement.height / 2;
    parts.ink.step(dt);

    const s = state.current;
    if (!s.enc) {
      whale.visible = false;
      squid.visible = false;
      if (useOperationStore.getState().operation) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      // The other sperm whale is out: look again shortly
      if (spermWhaleTraffic.dive) {
        s.wait = 10;
        return;
      }
      camera.getWorldDirection(forward);
      s.enc = planEncounter(camera.position.toArray(), forward.toArray(), rand);
      s.t = 0;
      s.nextClick = 1;
      s.inked = false;
      spermWhaleTraffic.encounter = true;
    }

    s.t += dt;
    const enc = s.enc;
    if (s.t >= DURATION) {
      s.enc = null;
      s.wait = nextGap(rand);
      whale.visible = false;
      squid.visible = false;
      spermWhaleTraffic.encounter = false;
      return;
    }

    const st = encounterAt(enc, s.t);
    whale.visible = st.whale.visible;
    whale.position.set(...st.whale.position);
    whale.quaternion.set(...st.whale.quaternion);
    spermWhaleUniforms.uSwim.value += dt * Math.PI * 2 * STROKE_RATE * (0.4 + 0.6 * st.whale.stroke);
    spermWhaleUniforms.uStroke.value = st.whale.stroke;

    squid.visible = st.squid.visible;
    squid.position.set(...st.squid.position);
    squid.quaternion.set(...st.squid.quaternion);
    squidUniforms.uTime.value += dt;
    squidUniforms.uWrap.value = st.squid.wrap;
    squidUniforms.uFlail.value = st.squid.flail;
    squidUniforms.uBundle.value = st.squid.bundle;

    // Ink: a burst as it lets go, then a trail behind it for a moment
    const tau = s.t - ESCAPE_AT;
    if (tau >= 0 && !s.inked) {
      s.inked = true;
      for (let k = 0; k < 160; k++) parts.ink.spawn(st.squid.position, rand);
    }
    if (tau >= 0 && tau < 1.5) {
      for (let k = 0; k < Math.ceil(80 * dt); k++) parts.ink.spawn(st.squid.position, rand);
    }

    // Clicks: regular as it comes in, a buzz as it gives chase
    const near = 1 - Math.min(camera.position.distanceTo(whale.position) / HEARING, 1);
    const buzzing = tau > SHAKE && tau < SHAKE + BUZZ_LENGTH;
    const clicking = s.t < ESCAPE_AT * 0.55 || buzzing;
    s.nextClick -= dt;
    if (clicking && s.nextClick <= 0 && near > 0) {
      s.nextClick = buzzing ? 1 / BUZZ_RATE : CLICK_MIN + rand() * (CLICK_MAX - CLICK_MIN);
      underwaterAudio.click(near * (buzzing ? 0.75 : 1));
    }
  });

  return (
    <>
      <mesh ref={whaleRef} geometry={parts.whaleGeometry} material={parts.whaleMaterial} visible={false} />
      <mesh ref={squidRef} geometry={parts.squidGeometry} material={parts.squidMaterial} visible={false} frustumCulled={false} />
      <points geometry={parts.ink.geometry} material={parts.inkMaterial} frustumCulled={false} />
    </>
  );
}
