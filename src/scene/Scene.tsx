import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';

import {
  Ocean,
  VesselSky,
  SkyEnvironment,
  Lighting,
  Atmosphere,
  SeaStateDriver,
} from './Environment';
import { CameraController } from './Camera/CameraController';
import { FlyControls } from './Camera/FlyControls';
import { WaterlineBob } from './Camera/WaterlineBob';
import { VesselModel } from './Vessel/VesselModel';
import { ComponentHotspots } from './Vessel/ComponentHotspots';
import { MeshHighlighter } from './Vessel/MeshHighlighter';
import { VesselAnimations } from './Vessel/VesselAnimations';
import { VesselMotion } from './Vessel/VesselMotion';
import { HullSpray } from './Vessel/HullSpray';
import { SurveyDrone } from './Vessel/SurveyDrone';
import { Helicopter } from './Vessel/Helicopter';
import { BalloonLauncher, WeatherBalloon } from './Vessel/Radiosonde';
import { DolphinPod } from './Wildlife/DolphinPod';
import { Seabirds } from './Wildlife/Seabirds';
import { SurfacingWhale } from './Wildlife/SurfacingWhale';
import { BreachingWhale } from './Wildlife/BreachingWhale';
import { MobulaRays } from './Wildlife/MobulaRays';
import { FrigatePiracy } from './Wildlife/FrigatePiracy';
import { ShearwaterRaft } from './Wildlife/ShearwaterRaft';
import { Tropicbirds } from './Wildlife/Tropicbirds';
import { OrcaPod } from './Wildlife/OrcaPod';
import { FlyingFish } from './Wildlife/FlyingFish';
import { Pelican } from './Wildlife/Pelican';
import { Gannets } from './Wildlife/Gannets';
import { Waterspout } from './Wildlife/Waterspout';
import { RainSquall } from './Wildlife/RainSquall';
import { Thunderstorm } from './Wildlife/Thunderstorm';
import { Contrail } from './Wildlife/Contrail';
import { TourDriver } from './Tour/TourDriver';
import { SceneReadyNotifier } from './SceneReadyNotifier';
import { PerfProbeGate } from './PerfProbe';
import { PostProcessing } from './PostProcessing';
import { MarineSnow } from './Underwater/MarineSnow';
import { Bubbles } from './Underwater/Bubbles';
import { WaterSurface } from './Underwater/WaterSurface';
import { CausticProjector } from './Underwater/CausticProjector';
import { LightShafts } from './Underwater/LightShafts';
import { Seafloor } from './Underwater/Seafloor';
import { SeafloorScatter } from './Underwater/SeafloorScatter';
import { CoralGarden } from './Underwater/CoralGarden';
import { VentField } from './Underwater/VentField';
import { WhalePasses } from './Underwater/WhalePasses';
import { BubbleNetFeeding } from './Underwater/BubbleNetFeeding';
import { SpermWhale } from './Underwater/SpermWhale';
import { GiantSquid } from './Underwater/GiantSquid';
import { TunaSchool } from './Underwater/TunaSchool';
import { Jellyfish } from './Underwater/Jellyfish';
import { CombJellies } from './Underwater/CombJellies';
import { MantaRays } from './Underwater/MantaRays';
import { SharkPatrol } from './Underwater/SharkPatrol';
import { HammerheadSchool } from './Underwater/HammerheadSchool';
import { BarracudaTornado } from './Underwater/BarracudaTornado';
import { WhaleShark } from './Underwater/WhaleShark';
import { DielMigration } from './Underwater/DielMigration';
import { Siphonophore } from './Underwater/Siphonophore';
import { Oarfish } from './Underwater/Oarfish';
import { SeaTurtles } from './Underwater/SeaTurtles';
import { Sunfish } from './Underwater/Sunfish';
import { Octopus } from './Underwater/Octopus';
import { Cuttlefish } from './Underwater/Cuttlefish';
import { GardenEels } from './Underwater/GardenEels';
import { BaitBall } from './Underwater/BaitBall';
import { Anglerfish } from './Underwater/Anglerfish';
import { SiltClouds } from './Underwater/SiltClouds';
import { MultibeamSurvey } from './Underwater/MultibeamSurvey';
import { RovOperation } from './Underwater/RovOperation';
import { FishSchools } from './Underwater/FishSchools';
import { Drifters } from './Underwater/Drifters';
import { StirredGlow } from './Underwater/StirredGlow';
import { HullCaustics } from './Underwater/HullCaustics';
import { CameraDrift } from './Underwater/CameraDrift';
import { CameraDepthWatcher } from './Underwater/CameraDepthWatcher';
import { vessel } from '@data/vessel';
import { useSceneStore } from '@store/scene.store';
import { useUIStore } from '@store/ui.store';

const defaultCam = vessel.defaultCamera;

/**
 * Scene — root R3F Canvas composition.
 *
 * Responsibilities:
 *   - Configure the WebGL renderer (tone mapping, shadows, DPR)
 *   - Compose environment layers (atmosphere → sky → lighting → ocean)
 *   - Mount the vessel representation (placeholder → real model in 1.4)
 *   - Own post-processing passes
 *   - The Canvas is pointer-events:none where the UI layer sits on top
 *
 * The Canvas itself has no business logic. It only renders what the
 * store tells it to.
 */
interface SceneProps {
  /** GPU context dropped — App shows the recovery screen. */
  onContextLost?: () => void;
  /** Context came back (after preventDefault on the lost event). */
  onContextRestored?: () => void;
}

export function Scene({ onContextLost, onContextRestored }: SceneProps) {
  const clearSelection = useSceneStore((s) => s.clearSelection);
  const resetCamera    = useSceneStore((s) => s.resetCamera);
  const closePanel     = useUIStore((s) => s.closePanel);
  const isUnderwater   = useSceneStore((s) => s.isSubmerged);
  const quality        = useUIStore((s) => s.quality);

  function handlePointerMissed() {
    clearSelection();
    closePanel();
    resetCamera(vessel.defaultCamera);
  }

  return (
    <Canvas
      shadows
      // Pixel count dominates on phones (DPR 3): every full-screen pass and
      // the ocean's per-pixel shading scale with it, so low quality caps at
      // 1.5× (~44% fewer pixels than 2×)
      dpr={quality === 'low' ? [1, 1.5] : [1, 2]}
      camera={{
        position: defaultCam.position,
        fov: defaultCam.fov ?? 50,
        near: 0.5,
        far: 6000,
      }}
      gl={{
        antialias: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 0.75,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
      // Clicking empty space (ocean/sky) deselects the active component
      onPointerMissed={handlePointerMissed}
      onCreated={({ gl }) => {
        // preventDefault signals the browser we want the context restored
        // rather than permanently lost
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          onContextLost?.();
        });
        gl.domElement.addEventListener('webglcontextrestored', () => {
          onContextRestored?.();
        });
      }}
      aria-label="3D interactive model of R/V Pelagic Horizon research vessel"
      style={{ width: '100%', height: '100%' }}
    >
      {/* ── Atmosphere sets fog and background color first ── */}
      <Atmosphere />
      {/* Eases the live sea toward the sea-state slider, ahead of every
          frame callback that samples the waves */}
      <SeaStateDriver />

      <Suspense fallback={null}>
        {/* Sky dome hidden underwater — the camera is below the skybox sphere
            so it would render incorrectly and break the underwater look */}
        {!isUnderwater && <VesselSky />}
        {/* Sky reflections on PBR materials — surface only: underwater,
            open-sky lighting on the hull and fish would be wrong */}
        {!isUnderwater && <SkyEnvironment />}
        <Lighting />
        <Ocean />
        {/* Hull and its hotspot markers heave, pitch, and roll as one body */}
        <VesselMotion>
          <VesselModel />
          {/* Weather-balloon launcher on the aft deck */}
          <BalloonLauncher />
          {/* Interactive hotspots for each vessel component */}
          {!isUnderwater && <ComponentHotspots />}
        </VesselMotion>
        {/* Spray where the swell slams into the hull (world space) */}
        <HullSpray />
        {/* The survey drone flying photo runs off the helideck and back */}
        <SurveyDrone />
        {/* A crew-change helicopter visiting the helideck while the drone is out */}
        <Helicopter />
        {/* Now and then it sends a weather balloon up */}
        <WeatherBalloon />
        {/* A pod of dolphins circling the ship, leaping as they go */}
        <DolphinPod />
        {/* Gulls kiting over the mast, albatrosses skimming the swell */}
        <Seabirds />
        {/* Now and then a humpback surfaces in view, blows and dives */}
        <SurfacingWhale />
        {/* Now and then a humpback breaches, sometimes twice */}
        <BreachingWhale />
        {/* Now and then a patch of sea erupts with leaping mobula rays */}
        <MobulaRays />
        {/* Now and then a pod of orcas travels past, one spy-hopping */}
        <OrcaPod />
        {/* Schools of flying fish bursting out and gliding over the swell */}
        <FlyingFish />
        {/* A brown pelican now and then plunge-diving for fish */}
        <Pelican />
        {/* Now and then a flock of gannets plunge-dives on a shoal */}
        <Gannets />
        {/* Now and then frigatebirds rob a booby of its fish in mid-air */}
        <FrigatePiracy />
        {/* Now and then a raft of shearwaters lifts off the sea and shears away */}
        <ShearwaterRaft />
        {/* Now and then a pair of tropicbirds courts round the ship in tandem */}
        <Tropicbirds />
        {/* Now and then a waterspout forms out on the horizon */}
        <Waterspout />
        {/* Now and then a rain squall drifts across the horizon */}
        <RainSquall />
        {/* Now and then a thunderstorm on the horizon, its thunder rolling in late */}
        <Thunderstorm />
        {/* Now and then an airliner crosses far off, drawing a contrail */}
        <Contrail />
        {/* Green turtles cruising round the ship, surfacing to breathe */}
        <SeaTurtles />
        {/* An ocean sunfish: finning, then basking on its side at the surface */}
        <Sunfish />
        {/* Applies emissive highlight to bound meshes when a component is selected */}
        <MeshHighlighter />
        {/* Procedural always-on animations (radar rotation, etc.) */}
        <VesselAnimations />
      </Suspense>

      {/* Camera controller always active, not behind Suspense */}
      <CameraController />
      {/* Free flight: takes the camera over in fly mode */}
      <FlyControls />
      {/* A camera parked at the sea surface floats on the swell */}
      <WaterlineBob />

      {/* Tour driver — listens to tour store, focuses camera, auto-advances */}
      <TourDriver />

      {/* Bridges Three.js load progress into the UI store for LoadingScreen */}
      <SceneReadyNotifier />

      {/* Frame stats for the performance overlay — mounted only while shown */}
      <PerfProbeGate />

      {/* ── Underwater effects (all self-gate on cameraMode) ─────────────── */}
      {/* Shimmering BackSide water-surface ceiling at y ≈ 0 */}
      <WaterSurface />
      {/* Sandy animated seafloor with procedural dune relief at y = −55 */}
      <Seafloor />
      {/* Instanced rocks and debris seated on the seafloor terrain */}
      <SeafloorScatter />
      {/* Sea whips and sea pens swaying in the bottom current */}
      <CoralGarden />
      {/* A shallow hydrothermal vent: mound, bacterial mat, plume, gas */}
      <VentField />
      {/* Now and then a humpback crosses the view, and sings */}
      <WhalePasses />
      {/* Now and then three humpbacks bubble-net feed on a herring shoal */}
      <BubbleNetFeeding />
      {/* Now and then a sperm whale dives past, clicking */}
      <SpermWhale />
      {/* Now and then a sperm whale wrestles a giant squid in the deep */}
      <GiantSquid />
      {/* Now and then a school of yellowfin tuna tears across the view */}
      <TunaSchool />
      {/* Blooms of jet-swimming jellies in mid-water */}
      <Jellyfish />
      {/* Comb jellies drift round the diver, rainbows running down their comb rows */}
      <CombJellies />
      {/* Giant mantas wheeling round the ship, somersaulting now and then */}
      <MantaRays />
      {/* Oceanic whitetips circling in the deep water below them */}
      <SharkPatrol />
      {/* Scalloped hammerheads milling in a loose stream */}
      <HammerheadSchool />
      {/* A tornado of barracuda mills in the deep, opening round the camera */}
      <BarracudaTornado />
      {/* A whale shark cruising slowly at mid-water, remoras on its belly */}
      <WhaleShark />
      {/* Lanternfish rising out of the deep when the camera reaches the twilight zone */}
      <DielMigration />
      {/* A giant siphonophore drifting through the twilight zone, glowing in waves */}
      <Siphonophore />
      {/* A giant oarfish hanging head-up in the deep, its crimson fin rippling */}
      <Oarfish />
      {/* A sardine bait ball off the side, a sailfish slashing through it */}
      <BaitBall />
      {/* An octopus on the floor that inks and jets off if you get close */}
      <Octopus />
      {/* A cuttlefish hovers over the sand, flashing its skin displays */}
      <Cuttlefish />
      {/* A colony of garden eels that sink into the sand as you approach */}
      <GardenEels />
      {/* An anglerfish fishing with its glowing lure in the dark */}
      <Anglerfish />
      {/* Multibeam survey: swath painted on the floor + the acoustic fan */}
      <MultibeamSurvey />
      {/* ROV dive: vehicle, umbilical, lamp beams, light on the floor */}
      <RovOperation />
      {/* Additive caustic light patterns projected downward from near-surface */}
      <CausticProjector />
      {/* Volumetric god-ray light shaft columns from the surface */}
      <LightShafts />
      {/* Organic detritus drifting downward */}
      <MarineSnow />
      {/* Rising air bubbles from hull surfaces */}
      <Bubbles />
      {/* Instanced fish schools orbiting the vessel at depth bands */}
      <FishSchools />
      {/* Bioluminescent plankton glow below ~25 m display depth */}
      <Drifters />
      {/* Bioluminescence flashing where the camera and ROV stir the water */}
      <StirredGlow />
      {/* Silt lifted off the bed by the ROV's wash and the camera */}
      <SiltClouds />
      {/* Drives caustic shimmer on submerged hull materials (always mounted —
          strength eases to 0 above water) */}
      <HullCaustics />
      {/* Gentle buoyancy sway on the camera while underwater */}
      <CameraDrift />

      {/* Watches camera Y each frame — auto-switches underwater/surface mode
          and keeps cameraDepth current for the DepthGauge HUD */}
      <CameraDepthWatcher />

      <PostProcessing />
    </Canvas>
  );
}
