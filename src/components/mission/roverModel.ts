import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";

const BASE = "/models/m2020/";

export function gltfLoader() {
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath("/draco/");
  loader.setDRACOLoader(draco);
  return loader;
}

let sharedBump: THREE.Texture | null = null;

function panelBump() {
  if (sharedBump) return sharedBump;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#808080";
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#2f2f2f";
    g.lineWidth = 3;
    for (let x = 0; x <= 256; x += 64) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 256);
      g.stroke();
    }
    for (let y = 0; y <= 256; y += 48) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(256, y);
      g.stroke();
    }
    g.fillStyle = "#ececec";
    for (let x = 18; x < 250; x += 32) {
      for (let y = 16; y < 250; y += 24) {
        g.beginPath();
        g.arc(x, y, 2.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  sharedBump = new THREE.CanvasTexture(c);
  sharedBump.wrapS = THREE.RepeatWrapping;
  sharedBump.wrapT = THREE.RepeatWrapping;
  sharedBump.repeat.set(3, 2);
  return sharedBump;
}

function pivot(ox: number, oy: number, oz: number) {
  const g = new THREE.Group();
  g.rotation.x = Math.PI;
  g.position.set(ox, -oy, -oz);
  return g;
}

/** NASA/JPL-Caltech m2020.urdf meshes. Vertices are in the CAD frame; the visual origin puts them on the link. */
export function attachM2020(groups: Record<string, THREE.Object3D>) {
  const loader = gltfLoader();
  const jobs: Promise<void>[] = [];
  const add = (file: string, parent: THREE.Object3D, ox: number, oy: number, oz: number, shadow: boolean) => {
    jobs.push(
      loader
        .loadAsync(`${BASE}${file}`)
        .then((gltf) => {
          gltf.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = shadow;
            mesh.receiveShadow = true;
            const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of list) {
              const m = mat as THREE.MeshStandardMaterial;
              if (!m?.isMeshStandardMaterial || m.userData.tuned) continue;
              m.userData.tuned = true;
              if (m.map) {
                m.map.colorSpace = THREE.SRGBColorSpace;
                m.map.anisotropy = 16;
                m.map.needsUpdate = true;
                m.color.set(0xffffff);
                m.metalness = 0.2;
                m.roughness = 0.4;
                m.envMapIntensity = 0.9;
                m.bumpMap = null;
                m.bumpScale = 0;
              } else {
                m.color.set(0xc5c3bc);
                m.metalness = 0.32;
                m.roughness = 0.46;
                m.envMapIntensity = 0.75;
                if (!m.bumpMap) m.bumpMap = panelBump();
                m.bumpScale = 0.04;
              }
              m.needsUpdate = true;
            }
          });
          const p = pivot(ox, oy, oz);
          if (file === "CHASSIS.gltf") p.name = "chassis-skin";
          p.add(gltf.scene);
          parent.add(p);
        })
        .catch(() => undefined),
    );
  };
  const rover = groups.rover;
  const cad: [string, boolean][] = [
    ["CHASSIS.gltf", true],
    ["CenterDifferential.gltf", false],
    ["RSM.gltf", true],
    ["RSM_Head.gltf", true],
    ["HGA_AZ.gltf", false],
    ["HGA_EL.gltf", false],
    ["Arm_LINK_1.gltf", true],
    ["Arm_LINK_2.gltf", true],
    ["Arm_LINK_3.gltf", true],
    ["Arm_LINK_4.gltf", true],
    ["Arm_LINK_5.gltf", true],
    ["Turret.gltf", true],
  ];
  for (const [file, shadow] of cad) add(file, rover, 0.09002, 0, -1.13338, shadow);
  add("Left_Rocker.gltf", groups.rock_l, -0.214, 0.79959, -0.2405, true);
  add("Right_Rocker.gltf", groups.rock_r, -0.214, -0.79959, -0.2405, true);
  add("Left_Bogie.gltf", groups.bog_l, 0.54, 0.91959, -0.4705, true);
  add("Right_Bogie.gltf", groups.bog_r, 0.54, -0.91959, -0.4705, true);
  add("Steer_LeftFront.gltf", groups.steer_fl, -1.095, 1.0625, -0.8705, false);
  add("Steer_RightFront.gltf", groups.steer_fr, -1.095, -1.0625, -0.8705, false);
  add("Steer_LeftRear.gltf", groups.steer_rl, 1.165, 1.0625, -0.8705, false);
  add("Steer_RightRear.gltf", groups.steer_rr, 1.165, -1.0625, -0.8705, false);
  add("Wheel_LeftFront.gltf", groups.wheel_fl, -1.095, 1.0625, -0.8705, true);
  add("Wheel_RightFront.gltf", groups.wheel_fr, -1.095, -1.0625, -0.8705, true);
  add("Wheel_LeftMiddle.gltf", groups.wheel_ml, 0.09002, 1.1845, -0.8705, true);
  add("Wheel_RightMiddle.gltf", groups.wheel_mr, 0.09002, -1.1845, -0.8705, true);
  add("Wheel_LeftRear.gltf", groups.wheel_rl, 1.165, 1.0625, -0.8705, true);
  add("Wheel_RightRear.gltf", groups.wheel_rr, 1.165, -1.0625, -0.8705, true);
  return Promise.all(jobs);
}
