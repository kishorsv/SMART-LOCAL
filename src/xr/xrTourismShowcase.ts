import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';

export interface ShowcaseGameState {
  phase: 'title' | 'playing' | 'paused' | 'victory';
  collected: number;
  total: number;
  score: number;
  elapsedSec: number;
  muted: boolean;
  lastFoundLabel: string;
}

interface HeritageRelic {
  id: string;
  label: string;
  group: THREE.Group;
  collected: boolean;
  baseY: number;
}

class SoundSynth {
  private ctx: AudioContext | null = null;
  muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx?.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playPickup(index: number) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const freq = notes[index % notes.length];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.34);
  }

  playVictory() {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = ctx.currentTime + i * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.75);
    });
  }

  dispose() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}

class HighlandValleyShowcaseScript extends xb.Script {
  private dioramaRoot = new THREE.Group();
  private playerGroup = new THREE.Group();
  private waterfallMist!: THREE.Points;
  private relics: HeritageRelic[] = [];
  private envRT: THREE.WebGLRenderTarget | null = null;
  private synth = new SoundSynth();
  private keysPressed = new Set<string>();
  private clock = new THREE.Clock();
  private targetPos = new THREE.Vector3(0, 0.26, 0.45);
  private disposedGeos: THREE.BufferGeometry[] = [];
  private disposedMats: THREE.Material[] = [];

  public state: ShowcaseGameState = {
    phase: 'title',
    collected: 0,
    total: 6,
    score: 0,
    elapsedSec: 0,
    muted: false,
    lastFoundLabel: 'Ready to explore the Highland Valley',
  };

  private onStateChange: (state: ShowcaseGameState) => void;

  constructor(onStateChange: (state: ShowcaseGameState) => void) {
    super();
    this.onStateChange = onStateChange;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposedMats.push(m);
    return m;
  }

  init() {
    // Environment lighting via RoomEnvironment (guarding low-end contexts)
    try {
      const renderer = xb.core.renderer;
      if (renderer instanceof THREE.WebGLRenderer) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        xb.core.scene.environment = this.envRT.texture;
        pmrem.dispose();
      }
      xb.core.scene.fog = new THREE.FogExp2(0x162b1f, 0.09);
    } catch {
      // Fallback to direct lights only
    }

    // Warm sunlit key + cool alpine sky hemisphere + subtle earth rim
    const hemi = new THREE.HemisphereLight(0xd8ecff, 0x2f432e, 1.5);
    this.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe6bd, 2.4);
    sun.position.set(4.5, 6.2, 3.2);
    this.add(sun);

    const rim = new THREE.DirectionalLight(0x88c7b8, 0.85);
    rim.position.set(-4, 2.5, -3.5);
    this.add(rim);

    // Position the valley table comfortably in front of the viewer
    this.dioramaRoot.position.set(0, Math.max(0.85, xb.user.height - 0.55), -Math.min(1.6, xb.user.objectDistance + 0.15));
    this.dioramaRoot.scale.setScalar(0.85);
    this.add(this.dioramaRoot);

    this.buildValleyBase();
    this.buildCedarHomestay(new THREE.Vector3(-0.62, 0.08, -0.22));
    this.buildWaterfallLagoon(new THREE.Vector3(0.68, 0.04, -0.35));
    this.buildArtisanKilnPavilion(new THREE.Vector3(-0.52, 0.06, 0.42));
    this.buildTeaTerraceGrove();
    this.buildPlayerExplorer();
    this.buildHeritageRelics();

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.emitState();
  }

  private buildValleyBase() {
    // Stepped earth pedestal + terraced emerald hill contours
    const baseMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.9, metalness: 0.05 })
    );
    const grassDark = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e5631, roughness: 0.85, metalness: 0.02 })
    );
    const grassMid = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2d6e41, roughness: 0.82, metalness: 0.02 })
    );
    const grassLight = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x488b54, roughness: 0.8, metalness: 0.02 })
    );

    const plinth = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.38, 1.48, 0.14, 48)), baseMat);
    plinth.position.y = -0.07;
    this.dioramaRoot.add(plinth);

    const meadow = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.32, 1.36, 0.06, 48)), grassMid);
    meadow.position.y = 0.02;
    this.dioramaRoot.add(meadow);

    // Three organic terraced highland ridges
    const terrace1 = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.52, 0.68, 0.16, 28)), grassDark);
    terrace1.position.set(0.62, 0.11, -0.42);
    this.dioramaRoot.add(terrace1);

    const terrace2 = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.36, 0.5, 0.2, 24)), grassLight);
    terrace2.position.set(0.72, 0.23, -0.48);
    this.dioramaRoot.add(terrace2);

    const westRidge = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.42, 0.62, 0.12, 24)), grassLight);
    westRidge.position.set(-0.66, 0.09, -0.26);
    this.dioramaRoot.add(westRidge);

    // Winding stone footpath using stepped pavers
    const stoneMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcfc7b8, roughness: 0.92, metalness: 0.04 })
    );
    const paverGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.06, 0.02, 10));
    const pathCoords: Array<[number, number]> = [
      [0.0, 0.78],
      [-0.08, 0.6],
      [-0.22, 0.44],
      [-0.36, 0.25],
      [-0.4, 0.04],
      [-0.2, -0.08],
      [0.05, -0.14],
      [0.28, -0.18],
      [0.44, -0.08],
    ];
    for (const [px, pz] of pathCoords) {
      const paver = new THREE.Mesh(paverGeo, stoneMat);
      paver.position.set(px, 0.055, pz);
      this.dioramaRoot.add(paver);
    }
  }

  private buildCedarHomestay(pos: THREE.Vector3) {
    const cottage = new THREE.Group();
    cottage.position.copy(pos);
    cottage.rotation.y = 0.42;

    const stoneMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x8e867c, roughness: 0.9 }));
    const cedarMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x7c5032, roughness: 0.72 }));
    const darkWoodMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4b2f1d, roughness: 0.78 }));
    const roofMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b483d, roughness: 0.7 }));
    const glowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffe4a1,
        emissive: 0xffb347,
        emissiveIntensity: 1.4,
        roughness: 0.3,
      })
    );

    // 1. Foundation & veranda deck
    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.06, 0.36)), stoneMat);
    deck.position.y = 0.03;
    cottage.add(deck);

    // 2. Main cedar cabin body
    const walls = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.2, 0.24)), cedarMat);
    walls.position.set(0, 0.16, -0.03);
    cottage.add(walls);

    // 3. Pitched hipped roof (pyramid cone)
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.34, 0.16, 4)), roofMat);
    roof.position.set(0, 0.33, -0.01);
    roof.rotation.y = Math.PI / 4;
    cottage.add(roof);

    // 4. Timber veranda posts (4)
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.19, 8));
    const postOffsets: Array<[number, number]> = [
      [-0.19, 0.13],
      [-0.07, 0.13],
      [0.07, 0.13],
      [0.19, 0.13],
    ];
    for (const [x, z] of postOffsets) {
      const p = new THREE.Mesh(postGeo, darkWoodMat);
      p.position.set(x, 0.15, z);
      cottage.add(p);
    }

    // 5. Veranda railing bar
    const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.4, 0.018, 0.018)), darkWoodMat);
    rail.position.set(0, 0.11, 0.13);
    cottage.add(rail);

    // 6. Warm illuminated windows & front door
    const winGeo = this.trackGeo(new THREE.BoxGeometry(0.065, 0.065, 0.015));
    const winL = new THREE.Mesh(winGeo, glowMat);
    winL.position.set(-0.08, 0.17, 0.092);
    cottage.add(winL);
    const winR = new THREE.Mesh(winGeo, glowMat);
    winR.position.set(0.08, 0.17, 0.092);
    cottage.add(winR);

    const door = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.12, 0.016)), darkWoodMat);
    door.position.set(0, 0.12, 0.091);
    cottage.add(door);

    // 7. Hanging lantern orb
    const lantern = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.018, 12, 12)), glowMat);
    lantern.position.set(0.16, 0.22, 0.13);
    cottage.add(lantern);

    this.dioramaRoot.add(cottage);
  }

  private buildWaterfallLagoon(pos: THREE.Vector3) {
    const group = new THREE.Group();
    group.position.copy(pos);

    const cliffMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4d5651, roughness: 0.92 }));
    const waterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2aa89b,
        emissive: 0x0b4c47,
        emissiveIntensity: 0.4,
        roughness: 0.18,
        metalness: 0.15,
        transparent: true,
        opacity: 0.88,
      })
    );
    const cascadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xbcf2ef,
        emissive: 0x4fc3bd,
        emissiveIntensity: 0.6,
        roughness: 0.25,
        transparent: true,
        opacity: 0.86,
      })
    );
    const bridgeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x6b4f3b, roughness: 0.82 }));

    const rock = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.26, 1)), cliffMat);
    rock.scale.set(1.1, 1.5, 0.85);
    rock.position.set(0.08, 0.26, -0.14);
    group.add(rock);

    const cascade = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.12, 0.36, 0.04)), cascadeMat);
    cascade.position.set(-0.02, 0.22, -0.02);
    cascade.rotation.x = 0.22;
    group.add(cascade);

    const lagoon = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.28, 0.3, 0.03, 28)), waterMat);
    lagoon.position.set(-0.08, 0.02, 0.12);
    group.add(lagoon);

    // Rustic timber footbridge across lagoon outlet
    const bridge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.022, 0.09)), bridgeMat);
    bridge.position.set(-0.12, 0.055, 0.28);
    bridge.rotation.y = -0.35;
    group.add(bridge);

    // Animated waterfall mist points
    const mistCount = 48;
    const positions = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      positions[i * 3] = pos.x - 0.04 + (Math.random() - 0.5) * 0.24;
      positions[i * 3 + 1] = pos.y + 0.06 + Math.random() * 0.34;
      positions[i * 3 + 2] = pos.z + 0.02 + (Math.random() - 0.5) * 0.18;
    }
    const mistGeo = this.trackGeo(new THREE.BufferGeometry());
    mistGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mistMat = this.trackMat(
      new THREE.PointsMaterial({ color: 0xe2fbfa, size: 0.026, transparent: true, opacity: 0.72 })
    );
    this.waterfallMist = new THREE.Points(mistGeo, mistMat);
    this.dioramaRoot.add(this.waterfallMist);

    this.dioramaRoot.add(group);
  }

  private buildArtisanKilnPavilion(pos: THREE.Vector3) {
    const group = new THREE.Group();
    group.position.copy(pos);

    const clayMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xb95c32, roughness: 0.76 }));
    const roofMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x82593e, roughness: 0.85 }));

    const kilnDome = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.11, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2)), clayMat);
    kilnDome.position.set(-0.08, 0.02, 0);
    group.add(kilnDome);

    const pot1 = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.032, 0.045, 0.07, 14)), clayMat);
    pot1.position.set(0.08, 0.055, 0.04);
    group.add(pot1);

    const pot2 = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.024, 0.034, 0.055, 14)), clayMat);
    pot2.position.set(0.14, 0.048, -0.02);
    group.add(pot2);

    const canopy = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.24, 0.1, 6)), roofMat);
    canopy.position.set(0.03, 0.22, 0);
    group.add(canopy);

    this.dioramaRoot.add(group);
  }

  private buildTeaTerraceGrove() {
    // Instanced evergreens & tea shrubs with organic color & scale variation
    const treeCount = 56;
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.018, 0.09, 7));
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c3e28, roughness: 0.9 }));
    const foliageGeo = this.trackGeo(new THREE.ConeGeometry(0.068, 0.19, 8));
    const foliageMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 }));

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const greens = [0x1c5330, 0x26693c, 0x357b46, 0x1e4d2b, 0x43884d];

    let placed = 0;
    for (let i = 0; i < 140 && placed < treeCount; i++) {
      const angle = (i * 2.39996) % (Math.PI * 2);
      const radius = 0.56 + ((i * 0.173) % 0.66);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      // Avoid covering cottage, waterfall pool, or starting trail
      if (Math.hypot(x + 0.62, z + 0.22) < 0.34) continue;
      if (Math.hypot(x - 0.68, z + 0.35) < 0.38) continue;
      if (Math.hypot(x, z - 0.62) < 0.28) continue;

      const s = 0.72 + ((i * 37) % 100) / 150;
      dummy.position.set(x, 0.08, z);
      dummy.scale.set(s, s, s);
      dummy.rotation.y = angle;
      dummy.updateMatrix();
      trunks.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(x, 0.18 * s + 0.04, z);
      dummy.updateMatrix();
      crowns.setMatrixAt(placed, dummy.matrix);

      color.setHex(greens[placed % greens.length]);
      crowns.setColorAt(placed, color);
      placed++;
    }
    trunks.count = placed;
    crowns.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

    this.dioramaRoot.add(trunks);
    this.dioramaRoot.add(crowns);
  }

  private buildPlayerExplorer() {
    // Explorer compass beacon (hovering brass & emerald traveler lantern)
    const brassMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xd97736, metalness: 0.65, roughness: 0.3 }));
    const coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfff3d1,
        emissive: 0xffa73b,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      })
    );

    const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.065, 0.012, 10, 24)), brassMat);
    ring.rotation.x = Math.PI / 2;
    this.playerGroup.add(ring);

    const orb = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.042, 0)), coreMat);
    this.playerGroup.add(orb);

    this.playerGroup.position.copy(this.targetPos);
    this.dioramaRoot.add(this.playerGroup);
  }

  private buildHeritageRelics() {
    const specs: Array<{ id: string; label: string; pos: [number, number, number] }> = [
      { id: 'relic-homestay', label: 'Cedar Veranda Tea Token', pos: [-0.46, 0.22, -0.05] },
      { id: 'relic-waterfall', label: 'Emerald Cascade Compass', pos: [0.5, 0.22, -0.14] },
      { id: 'relic-pottery', label: 'Kumbhar Terracotta Seal', pos: [-0.46, 0.2, 0.42] },
      { id: 'relic-terrace', label: 'Misty Tea Ridge Leaf', pos: [0.12, 0.22, -0.58] },
      { id: 'relic-spice', label: 'Coorg Cardamom Emblem', pos: [0.58, 0.2, 0.36] },
      { id: 'relic-overlook', label: 'Highland Steward Medallion', pos: [0.0, 0.24, 0.02] },
    ];

    const gemMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38d996,
        emissive: 0x16a36a,
        emissiveIntensity: 1.2,
        roughness: 0.2,
        metalness: 0.35,
      })
    );
    const haloMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfde68a,
        emissive: 0xd97736,
        emissiveIntensity: 0.9,
        roughness: 0.3,
      })
    );

    this.relics = specs.map((spec) => {
      const g = new THREE.Group();
      const gem = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.052, 0)), gemMat);
      const halo = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.075, 0.008, 8, 22)), haloMat);
      halo.rotation.x = Math.PI / 2;
      g.add(gem, halo);
      g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      g.userData.relicId = spec.id;
      this.dioramaRoot.add(g);
      return {
        id: spec.id,
        label: spec.label,
        group: g,
        collected: false,
        baseY: spec.pos[1],
      };
    });
  }

  public startGame() {
    this.state = {
      ...this.state,
      phase: 'playing',
      collected: 0,
      score: 0,
      elapsedSec: 0,
      lastFoundLabel: 'Move with WASD/Arrows or click any glowing relic',
    };
    this.targetPos.set(0, 0.24, 0.52);
    this.playerGroup.position.copy(this.targetPos);
    for (const r of this.relics) {
      r.collected = false;
      r.group.visible = true;
    }
    this.clock.getDelta();
    this.emitState();
  }

  public togglePause() {
    if (this.state.phase === 'playing') {
      this.state.phase = 'paused';
    } else if (this.state.phase === 'paused') {
      this.state.phase = 'playing';
      this.clock.getDelta();
    }
    this.emitState();
  }

  public toggleMute() {
    this.state.muted = !this.state.muted;
    this.synth.muted = this.state.muted;
    this.emitState();
  }

  public nudgeDirection(dx: number, dz: number) {
    if (this.state.phase !== 'playing') return;
    this.targetPos.x = THREE.MathUtils.clamp(this.targetPos.x + dx * 0.22, -1.08, 1.08);
    this.targetPos.z = THREE.MathUtils.clamp(this.targetPos.z + dz * 0.22, -1.02, 1.02);
  }

  public collectNearestRelic() {
    if (this.state.phase !== 'playing') return;
    const next = this.relics.find((r) => !r.collected);
    if (!next) return;
    this.targetPos.set(next.group.position.x, 0.24, next.group.position.z);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      this.keysPressed.add(k);
    } else if (k === 'p' || k === 'escape') {
      if (this.state.phase === 'playing' || this.state.phase === 'paused') {
        this.togglePause();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keysPressed.delete(e.key.toLowerCase());
  };

  onSelectEnd(event: xb.SelectEvent) {
    // Allow XR pinch / desktop click to guide the explorer toward tapped landmarks
    if (this.state.phase === 'title') {
      this.startGame();
      return;
    }
    if (this.state.phase !== 'playing') return;
    const hitPoint = event.intersection?.point;
    if (hitPoint) {
      const local = this.dioramaRoot.worldToLocal(hitPoint.clone());
      this.targetPos.x = THREE.MathUtils.clamp(local.x, -1.08, 1.08);
      this.targetPos.z = THREE.MathUtils.clamp(local.z, -1.02, 1.02);
    } else {
      this.collectNearestRelic();
    }
  }

  update() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = performance.now() * 0.001;

    // Gentle diorama ambient rotation on title/victory screens
    if (this.state.phase === 'title' || this.state.phase === 'victory') {
      this.dioramaRoot.rotation.y = Math.sin(t * 0.25) * 0.28;
    } else {
      this.dioramaRoot.rotation.y = THREE.MathUtils.lerp(this.dioramaRoot.rotation.y, 0, dt * 3);
    }

    // Animate waterfall mist particles
    if (this.waterfallMist) {
      const attr = this.waterfallMist.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) - dt * 0.28;
        if (y < 0.06) y = 0.42;
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
    }

    // Animate heritage relics
    for (const relic of this.relics) {
      if (relic.collected) continue;
      relic.group.rotation.y = t * 1.6;
      relic.group.position.y = relic.baseY + Math.sin(t * 2.6 + relic.group.position.x * 4) * 0.025;
    }

    if (this.state.phase === 'playing') {
      this.state.elapsedSec += dt;
      const speed = 0.95;
      if (this.keysPressed.has('w') || this.keysPressed.has('arrowup')) this.targetPos.z -= speed * dt;
      if (this.keysPressed.has('s') || this.keysPressed.has('arrowdown')) this.targetPos.z += speed * dt;
      if (this.keysPressed.has('a') || this.keysPressed.has('arrowleft')) this.targetPos.x -= speed * dt;
      if (this.keysPressed.has('d') || this.keysPressed.has('arrowright')) this.targetPos.x += speed * dt;

      this.targetPos.x = THREE.MathUtils.clamp(this.targetPos.x, -1.08, 1.08);
      this.targetPos.z = THREE.MathUtils.clamp(this.targetPos.z, -1.02, 1.02);

      this.playerGroup.position.lerp(this.targetPos, Math.min(1, dt * 7));
      this.playerGroup.position.y = 0.24 + Math.sin(t * 4) * 0.02;
      this.playerGroup.rotation.y = t * 1.9;

      // Check relic collection
      for (const relic of this.relics) {
        if (relic.collected) continue;
        const dist = Math.hypot(
          this.playerGroup.position.x - relic.group.position.x,
          this.playerGroup.position.z - relic.group.position.z
        );
        if (dist < 0.16) {
          relic.collected = true;
          relic.group.visible = false;
          this.state.collected += 1;
          this.state.score += 150 + Math.max(0, Math.round(50 - this.state.elapsedSec));
          this.state.lastFoundLabel = `Discovered: ${relic.label}`;
          this.synth.playPickup(this.state.collected - 1);

          if (this.state.collected >= this.state.total) {
            this.state.phase = 'victory';
            this.synth.playVictory();
          }
          this.emitState();
        }
      }

      // Throttled timer HUD tick
      if (Math.floor(this.state.elapsedSec * 4) !== Math.floor((this.state.elapsedSec - dt) * 4)) {
        this.emitState();
      }
    }
  }

  private emitState() {
    this.onStateChange({ ...this.state });
  }

  dispose() {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.synth.dispose();
    this.envRT?.dispose();
    for (const g of this.disposedGeos) g.dispose();
    for (const m of this.disposedMats) m.dispose();
  }
}

let activeShowcaseScript: HighlandValleyShowcaseScript | null = null;
let xrInitialized = false;

export async function openXrTourismShowcase(onExit: () => void) {
  const host = document.getElementById('xr-host-layer');
  const portalRoot = document.getElementById('portal-root');
  if (!host || !portalRoot) return;

  portalRoot.classList.add('hidden');
  host.classList.remove('hidden');

  let dockCollapsed = false;

  // Build crisp overlay HUD on top of XR Blocks canvas
  let hudContainer = document.getElementById('xr-showcase-hud');
  if (!hudContainer) {
    hudContainer = document.createElement('div');
    hudContainer.id = 'xr-showcase-hud';
    hudContainer.className = 'fixed inset-0 z-[70] pointer-events-none flex flex-col justify-between p-4 sm:p-6';
    document.body.appendChild(hudContainer);
  }
  hudContainer.classList.remove('hidden');

  const renderHud = (st: ShowcaseGameState) => {
    if (!hudContainer) return;
    hudContainer.innerHTML = `
      <div class="flex items-start justify-between gap-4">
        <div class="pointer-events-auto bg-[#0F2417]/85 backdrop-blur-md border border-white/15 rounded-xl px-4 py-2.5 text-white shadow-lg">
          <div class="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">3D XR Highland Valley</div>
          <div class="flex items-center gap-4 mt-1 font-mono text-sm tabular-nums">
            <span>Relics <strong>${st.collected}/${st.total}</strong></span>
            <span>Score <strong>${st.score}</strong></span>
            <span>Time <strong>${st.elapsedSec.toFixed(1)}s</strong></span>
          </div>
          <div class="text-xs text-emerald-100/80 mt-1">${st.lastFoundLabel}</div>
        </div>
        <div class="pointer-events-auto flex items-center gap-2">
          <button id="xr-btn-mute" class="px-3 py-2 rounded-lg bg-[#0F2417]/85 border border-white/15 text-xs font-semibold text-white hover:bg-emerald-900">
            ${st.muted ? 'Unmute Audio' : 'Mute Audio'}
          </button>
          ${
            st.phase === 'playing' || st.phase === 'paused'
              ? `<button id="xr-btn-pause" class="px-3 py-2 rounded-lg bg-[#0F2417]/85 border border-white/15 text-xs font-semibold text-white hover:bg-emerald-900">
                  ${st.phase === 'paused' ? 'Resume' : 'Pause'}
                </button>`
              : ''
          }
          <button id="xr-btn-exit" class="px-3.5 py-2 rounded-lg bg-white text-[#1A241E] text-xs font-semibold hover:bg-emerald-50 shadow-sm">
            Exit to Portal
          </button>
        </div>
      </div>

      ${
        st.phase === 'title'
          ? `
          <div class="pointer-events-auto self-center max-w-md w-full bg-[#0F2417]/90 backdrop-blur-md border border-emerald-400/25 rounded-2xl p-6 text-center text-white shadow-2xl">
            <div class="text-xs uppercase tracking-widest text-emerald-300 font-semibold">Interactive XR Heritage Trail</div>
            <h2 class="font-display text-2xl font-semibold mt-2">Explore the Highland Valley Diorama</h2>
            <p class="text-sm text-emerald-100/80 mt-2">
              Guide the traveler beacon across our 3D cedar homestay, emerald waterfall, artisan pottery kiln, and tea terraces to collect all 6 heritage relics.
            </p>
            <div class="mt-5 flex items-center justify-center gap-3">
              <button id="xr-btn-start" class="px-5 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#c5672a] text-white font-semibold text-sm shadow-md">
                Start Heritage Trail
              </button>
            </div>
          </div>
          `
          : st.phase === 'paused'
            ? `
            <div class="pointer-events-auto self-center max-w-sm w-full bg-[#0F2417]/92 backdrop-blur-md border border-white/20 rounded-2xl p-6 text-center text-white shadow-2xl">
              <h3 class="font-display text-xl font-semibold">Trail Paused</h3>
              <p class="text-sm text-emerald-100/80 mt-1">Take a breath in the misty highlands.</p>
              <div class="mt-4 flex items-center justify-center gap-2">
                <button id="xr-btn-resume" class="px-4 py-2 rounded-lg bg-[#1E5631] text-white text-sm font-semibold hover:bg-emerald-800">Resume</button>
                <button id="xr-btn-restart" class="px-4 py-2 rounded-lg bg-white/10 text-white text-sm font-semibold hover:bg-white/20">Restart</button>
              </div>
            </div>
            `
            : st.phase === 'victory'
              ? `
              <div class="pointer-events-auto self-center max-w-md w-full bg-[#0F2417]/92 backdrop-blur-md border border-emerald-400/35 rounded-2xl p-6 text-center text-white shadow-2xl">
                <div class="text-xs uppercase tracking-widest text-amber-300 font-semibold">Valley Mastered</div>
                <h3 class="font-display text-2xl font-semibold mt-1">All 6 Heritage Relics Collected</h3>
                <p class="font-mono text-sm text-emerald-200 mt-2 tabular-nums">Final Score: ${st.score} • Time: ${st.elapsedSec.toFixed(1)}s</p>
                <div class="mt-5 flex items-center justify-center gap-3">
                  <button id="xr-btn-restart" class="px-5 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#c5672a] text-white font-semibold text-sm">Play Again</button>
                  <button id="xr-btn-exit-win" class="px-4 py-2.5 rounded-xl bg-white text-[#1A241E] font-semibold text-sm hover:bg-emerald-50">Return to Portal</button>
                </div>
              </div>
              `
              : '<div></div>'
      }

      <div class="pointer-events-auto self-center flex flex-col items-center gap-2">
        <button id="xr-toggle-dock" class="px-3 py-1 rounded-full bg-[#0F2417]/80 border border-white/15 text-[11px] font-medium text-emerald-100 hover:bg-emerald-950">
          ${dockCollapsed ? 'Show Controls' : 'Hide Controls'}
        </button>
        ${
          !dockCollapsed
            ? `
            <div class="bg-[#0F2417]/85 backdrop-blur-md border border-white/15 rounded-2xl px-4 py-2.5 text-white flex flex-wrap items-center justify-center gap-2 text-xs shadow-lg">
              <span class="text-emerald-200/80 hidden sm:inline">WASD / Arrows / Click or XR Pinch</span>
              <button data-nudge="0,-1" class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold">North</button>
              <button data-nudge="-1,0" class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold">West</button>
              <button data-nudge="1,0" class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold">East</button>
              <button data-nudge="0,1" class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold">South</button>
              <button id="xr-btn-autostep" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-semibold">Guide to Next Relic</button>
            </div>
            `
            : ''
        }
      </div>
    `;

    const closeAll = () => {
      hudContainer?.classList.add('hidden');
      host.classList.add('hidden');
      portalRoot.classList.remove('hidden');
      // Hide XR Blocks canvas layers when returning to the web portal
      document.querySelectorAll('body > canvas, #XRButtonWrapper, xrblocks-simulator').forEach((el) => {
        (el as HTMLElement).style.display = 'none';
      });
      onExit();
    };

    document.getElementById('xr-btn-exit')?.addEventListener('click', closeAll);
    document.getElementById('xr-btn-exit-win')?.addEventListener('click', closeAll);
    document.getElementById('xr-btn-start')?.addEventListener('click', () => activeShowcaseScript?.startGame());
    document.getElementById('xr-btn-restart')?.addEventListener('click', () => activeShowcaseScript?.startGame());
    document.getElementById('xr-btn-pause')?.addEventListener('click', () => activeShowcaseScript?.togglePause());
    document.getElementById('xr-btn-resume')?.addEventListener('click', () => activeShowcaseScript?.togglePause());
    document.getElementById('xr-btn-mute')?.addEventListener('click', () => activeShowcaseScript?.toggleMute());
    document.getElementById('xr-btn-autostep')?.addEventListener('click', () => activeShowcaseScript?.collectNearestRelic());
    document.getElementById('xr-toggle-dock')?.addEventListener('click', () => {
      dockCollapsed = !dockCollapsed;
      if (activeShowcaseScript) renderHud(activeShowcaseScript.state);
    });
    hudContainer.querySelectorAll('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [dx, dz] = (btn.getAttribute('data-nudge') || '0,0').split(',').map(Number);
        activeShowcaseScript?.nudgeDirection(dx, dz);
      });
    });
  };

  if (!xrInitialized) {
    xrInitialized = true;
    activeShowcaseScript = new HighlandValleyShowcaseScript(renderHud);
    xb.add(activeShowcaseScript);
    const options = new xb.Options();
    await xb.init(options);
  } else {
    document.querySelectorAll('body > canvas, #XRButtonWrapper, xrblocks-simulator').forEach((el) => {
      (el as HTMLElement).style.display = '';
    });
    if (activeShowcaseScript) {
      renderHud(activeShowcaseScript.state);
    }
  }
}
