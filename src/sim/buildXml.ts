import { hfieldHeight, hfieldSpec } from "@/sim/moon";
import { RELICS } from "@/sim/relics";
import { ROCKS, rockSolid } from "@/sim/terrain";

/**
 * Mobility tree from nasa-jpl/m2020-urdf-models rover/m2020.urdf.
 * That URDF is +Z down, +Y right. MuJoCo here is +Z up, +Y left, so each
 * origin is (x, -y, -z). Inertias in the URDF are zeros; these are filled in.
 * Credit: NASA/JPL-Caltech.
 */
export const LRV_SCALE = 1.36;

function mj(x: number, y: number, z: number) {
  return `${x.toFixed(5)} ${(-y).toFixed(5)} ${(-z).toFixed(5)}`;
}

function rockXml() {
  return ROCKS.map((r, i) => {
    const body = rockSolid(r);
    const z = hfieldHeight(r.x, r.y) + body.crown - body.hz;
    return `<geom name="rock_${i}" type="ellipsoid" pos="${r.x.toFixed(2)} ${r.y.toFixed(2)} ${z.toFixed(3)}" size="${body.hx.toFixed(3)} ${body.hy.toFixed(3)} ${body.hz.toFixed(3)}" euler="0 0 ${body.yaw.toFixed(3)}" friction="1.05 0.02 0.002" solref="0.045 1.4" solimp="0.85 0.96 0.012" rgba="0 0 0 0"/>`;
  }).join("");
}

function relicXml() {
  const bits: string[] = [];
  const solid = (name: string, attrs: string) =>
    `<geom name="${name}" ${attrs} friction="0.85 0.01 0.001" solref="0.03 1.2" rgba="0.4 0.38 0.36 0"/>`;
  RELICS.forEach((r, i) => {
    if (r.kind === "lrv" && Math.hypot(r.x - 20, r.y + 1) < 4) return;
    const h = hfieldHeight(r.x, r.y);
    const id = `relic_${i}`;
    if (r.kind === "surveyor") {
      bits.push(solid(`${id}_b`, `type="box" pos="${r.x.toFixed(2)} ${r.y.toFixed(2)} ${(h + 1.05).toFixed(3)}" size="0.32 0.32 0.2"`));
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.4;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const x1 = r.x + c * 0.28;
        const y1 = r.y - s * 0.28;
        const x2 = r.x + c * 0.95;
        const y2 = r.y - s * 0.95;
        bits.push(
          solid(
            `${id}_l${k}`,
            `type="capsule" fromto="${x1.toFixed(3)} ${y1.toFixed(3)} ${(h + 0.9).toFixed(3)} ${x2.toFixed(3)} ${y2.toFixed(3)} ${(h + 0.06).toFixed(3)}" size="0.07"`,
          ),
        );
        bits.push(solid(`${id}_f${k}`, `type="sphere" pos="${x2.toFixed(3)} ${y2.toFixed(3)} ${(h + 0.08).toFixed(3)}" size="0.12"`));
      }
    } else if (r.kind === "alsep") {
      bits.push(solid(`${id}_b`, `type="box" pos="${r.x.toFixed(2)} ${r.y.toFixed(2)} ${(h + 0.28).toFixed(3)}" size="0.43 0.28 0.16"`));
      bits.push(
        solid(
          `${id}_r`,
          `type="cylinder" pos="${(r.x + 0.78).toFixed(2)} ${(r.y - 0.12).toFixed(2)} ${(h + 0.28).toFixed(3)}" size="0.17 0.18"`,
        ),
      );
      bits.push(
        solid(
          `${id}_m`,
          `type="capsule" fromto="${(r.x - 0.48).toFixed(2)} ${r.y.toFixed(2)} ${(h + 0.4).toFixed(3)} ${(r.x - 0.48).toFixed(2)} ${r.y.toFixed(2)} ${(h + 1.45).toFixed(3)}" size="0.02"`,
        ),
      );
    } else if (r.kind === "lm") {
      bits.push(solid(`${id}_b`, `type="box" pos="${r.x.toFixed(2)} ${r.y.toFixed(2)} ${(h + 1.45).toFixed(3)}" size="0.95 0.95 0.7"`));
      for (const [sx, sy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ] as const) {
        bits.push(
          solid(
            `${id}_${sx}${sy}`,
            `type="capsule" fromto="${(r.x + sx * 0.55).toFixed(2)} ${(r.y + sy * 0.55).toFixed(2)} ${(h + 1.05).toFixed(3)} ${(r.x + sx * 1.85).toFixed(2)} ${(r.y + sy * 1.85).toFixed(2)} ${(h + 0.1).toFixed(3)}" size="0.08"`,
          ),
        );
        bits.push(
          solid(
            `${id}_pad${sx}${sy}`,
            `type="sphere" pos="${(r.x + sx * 1.85).toFixed(2)} ${(r.y + sy * 1.85).toFixed(2)} ${(h + 0.1).toFixed(3)}" size="0.16"`,
          ),
        );
      }
    } else if (r.kind === "lrv") {
      bits.push(solid(`${id}_h`, `type="box" pos="${r.x.toFixed(2)} ${r.y.toFixed(2)} ${(h + 0.72).toFixed(3)}" size="${(1.28 * LRV_SCALE).toFixed(3)} ${(0.55 * LRV_SCALE).toFixed(3)} ${(0.22 * LRV_SCALE).toFixed(3)}"`));
      const sx = 0.95 * LRV_SCALE;
      const sy = 0.62 * LRV_SCALE;
      const sz = 0.34 * LRV_SCALE;
      for (const [wx, wy] of [
        [sx, sy],
        [sx, -sy],
        [-sx, sy],
        [-sx, -sy],
      ] as const) {
        bits.push(
          solid(`${id}_${wx.toFixed(2)}_${wy.toFixed(2)}`, `type="sphere" pos="${(r.x + wx).toFixed(2)} ${(r.y + wy).toFixed(2)} ${(h + sz).toFixed(3)}" size="${(0.37 * LRV_SCALE).toFixed(3)}"`),
        );
      }
    } else {
      bits.push(solid(`${id}_b`, `type="box" pos="${r.x.toFixed(2)} ${r.y.toFixed(2)} ${(h + 0.2).toFixed(3)}" size="0.34 0.28 0.16"`));
    }
  });
  const fh = hfieldHeight(6.4, -4.2);
  bits.push(solid("flagpole", `type="cylinder" pos="6.4 -4.2 ${(fh + 2.05).toFixed(3)}" size="0.045 2.05"`));
  return bits.join("\n");
}

export function buildMissionXml() {
  const rockL = mj(0.30402, -0.79959, -0.89288);
  const rockR = mj(0.30402, 0.79959, -0.89288);
  const bogL = mj(-0.754, -0.12, 0.23);
  const bogR = mj(-0.754, 0.12, 0.23);
  const steerLF = mj(0.881, -0.26291, 0.63);
  const steerRF = mj(0.881, 0.26291, 0.63);
  const steerLR = mj(-0.625, -0.14291, 0.4);
  const steerRR = mj(-0.625, 0.14291, 0.4);
  const wheelLM = mj(0.44998, -0.26491, 0.4);
  const wheelRM = mj(0.44998, 0.26491, 0.4);
  const field = hfieldSpec();
  // Gravity in this file is the Moon, 1.62 m/s². A Perseverance trial switches the
  // live option to 3.71 m/s² and says so. One MuJoCo world cannot hold both at once.
  // Perseverance masses sum to the published 1,025 kg (NASA). Link split is assumed:
  // chassis 955 kg, six wheels 6 kg, two rockers 8 kg, two bogies 5 kg, four steers 2 kg.
  // Inertias are the old trainer tensor scaled by 1025/1710. They are not a flight inertia.
  // Rocker and bogie stiffness is zero. The flight linkage has no coil spring.
  // rock_l and rock_r are tied so one angle is the negative of the other. That is the differential.
  // Wheel collision is a cylinder of radius 0.252 m, not a flexible shell. Soft contact stands in for a little give.
  // The lunar rover is this project's vehicle, not the Apollo LRV. Chassis 320 kg is assumed.
  return `<mujoco model="shackleton">
  <compiler angle="radian" autolimits="true"/>
  <option gravity="0 0 -1.62" timestep="0.008" integrator="implicitfast" solver="Newton" iterations="16" tolerance="1e-8">
    <flag warmstart="enable"/>
  </option>
  <default>
    <geom solref="0.02 1" solimp="0.9 0.95 0.001" condim="3" friction="0.95 0.015 0.001"/>
    <motor ctrlrange="-1 1" gear="62"/>
  </default>
  <asset>
    <hfield name="moon" nrow="${field.n}" ncol="${field.n}" size="${field.half} ${field.half} ${field.range.toFixed(4)} 0.3" elevation="${field.elevation}"/>
  </asset>
  <worldbody>
    <light pos="30 -10 18" dir="-0.7 0.15 -0.55" directional="true" diffuse="1 0.96 0.9"/>
    <geom name="ground" type="hfield" hfield="moon" pos="0 0 ${field.hmin.toFixed(4)}" friction="0.95 0.012 0.02" rgba="0.32 0.30 0.28 1"/>
    ${rockXml()}
    ${relicXml()}
    <body name="rover" pos="0 0 0.015">
      <freejoint name="rover_free"/>
      <inertial pos="0.05 0 0.52" mass="955" diaginertia="555 739 863"/>
      <site name="imu" pos="0 0 1.1"/>
      <geom name="belly" type="box" pos="0.05 0 1.08" size="1.05 0.42 0.12" friction="0.6 0.005 0.001" solref="0.06 1" rgba="0 0 0 0"/>
      <geom name="nose" type="box" pos="1.15 0 0.92" size="0.22 0.3 0.12" friction="0.6 0.005 0.001" solref="0.06 1" rgba="0 0 0 0"/>
      <body name="rock_l" pos="${rockL}">
        <inertial pos="0 0 -0.4" mass="8" diaginertia="0.8 0.27 0.8"/>
        <joint name="rock_l" type="hinge" axis="0 1 0" limited="true" range="-0.32 0.32" stiffness="900" damping="280" springref="0"/>
        <body name="steer_fl" pos="${steerLF}">
          <inertial pos="0 0 0" mass="2" diaginertia="0.03 0.03 0.015"/>
          <joint name="str_fl" type="hinge" axis="0 0 1" limited="true" range="-0.9 0.9" damping="4"/>
          <body name="wheel_fl">
            <joint name="drv_fl" type="hinge" axis="0 1 0" damping="1.1" armature="0.45"/>
            <geom name="whl_fl" type="sphere" size="0.252" mass="6" solref="0.025 1.2" solimp="0.92 0.97 0.002" friction="0.95 0.004 0.02" rgba="0.2 0.2 0.2 0"/>
          </body>
        </body>
        <body name="bog_l" pos="${bogL}">
          <inertial pos="0 0 -0.2" mass="5" diaginertia="0.3 0.12 0.3"/>
          <joint name="bog_l" type="hinge" axis="0 1 0" limited="true" range="-0.18 0.18" stiffness="600" damping="220" springref="0"/>
          <body name="wheel_ml" pos="${wheelLM}">
            <joint name="drv_ml" type="hinge" axis="0 1 0" damping="1.1" armature="0.45"/>
            <geom name="whl_ml" type="sphere" size="0.252" mass="6" solref="0.025 1.2" solimp="0.92 0.97 0.002" friction="0.95 0.004 0.02" rgba="0.2 0.2 0.2 0"/>
          </body>
          <body name="steer_rl" pos="${steerLR}">
            <inertial pos="0 0 0" mass="2" diaginertia="0.03 0.03 0.015"/>
            <joint name="str_rl" type="hinge" axis="0 0 1" limited="true" range="-0.9 0.9" damping="4"/>
            <body name="wheel_rl">
              <joint name="drv_rl" type="hinge" axis="0 1 0" damping="1.1" armature="0.45"/>
              <geom name="whl_rl" type="sphere" size="0.252" mass="6" solref="0.025 1.2" solimp="0.92 0.97 0.002" friction="0.95 0.004 0.02" rgba="0.2 0.2 0.2 0"/>
            </body>
          </body>
        </body>
      </body>
      <body name="rock_r" pos="${rockR}">
        <inertial pos="0 0 -0.4" mass="8" diaginertia="0.8 0.27 0.8"/>
        <joint name="rock_r" type="hinge" axis="0 1 0" limited="true" range="-0.32 0.32" stiffness="900" damping="280" springref="0"/>
        <body name="steer_fr" pos="${steerRF}">
          <inertial pos="0 0 0" mass="2" diaginertia="0.03 0.03 0.015"/>
          <joint name="str_fr" type="hinge" axis="0 0 1" limited="true" range="-0.9 0.9" damping="4"/>
          <body name="wheel_fr">
            <joint name="drv_fr" type="hinge" axis="0 1 0" damping="1.1" armature="0.45"/>
            <geom name="whl_fr" type="sphere" size="0.252" mass="6" solref="0.025 1.2" solimp="0.92 0.97 0.002" friction="0.95 0.004 0.02" rgba="0.2 0.2 0.2 0"/>
          </body>
        </body>
        <body name="bog_r" pos="${bogR}">
          <inertial pos="0 0 -0.2" mass="5" diaginertia="0.3 0.12 0.3"/>
          <joint name="bog_r" type="hinge" axis="0 1 0" limited="true" range="-0.18 0.18" stiffness="600" damping="220" springref="0"/>
          <body name="wheel_mr" pos="${wheelRM}">
            <joint name="drv_mr" type="hinge" axis="0 1 0" damping="1.1" armature="0.45"/>
            <geom name="whl_mr" type="sphere" size="0.252" mass="6" solref="0.025 1.2" solimp="0.92 0.97 0.002" friction="0.95 0.004 0.02" rgba="0.2 0.2 0.2 0"/>
          </body>
          <body name="steer_rr" pos="${steerRR}">
            <inertial pos="0 0 0" mass="2" diaginertia="0.03 0.03 0.015"/>
            <joint name="str_rr" type="hinge" axis="0 0 1" limited="true" range="-0.9 0.9" damping="4"/>
            <body name="wheel_rr">
              <joint name="drv_rr" type="hinge" axis="0 1 0" damping="1.1" armature="0.45"/>
              <geom name="whl_rr" type="sphere" size="0.252" mass="6" solref="0.025 1.2" solimp="0.92 0.97 0.002" friction="0.95 0.004 0.02" rgba="0.2 0.2 0.2 0"/>
            </body>
          </body>
        </body>
      </body>
    </body>
    <body name="lrv" pos="20 -1 ${(hfieldHeight(20, -1) + 0.1).toFixed(3)}">
      <freejoint name="lrv_free"/>
      <!-- Assumed mass for this original rover. Not the Apollo LRV empty mass of about 210 kg. -->
      <inertial pos="0 0 0.48" mass="320" diaginertia="70 120 140"/>
      <geom name="lrv_belly" type="box" pos="0 0 ${(0.78 * LRV_SCALE).toFixed(3)}" size="${(1.15 * LRV_SCALE).toFixed(3)} ${(0.48 * LRV_SCALE).toFixed(3)} 0.08" friction="0.5 0.004 0.001" solref="0.05 1" rgba="0 0 0 0"/>
      <body name="lrv_str_fl" pos="${(0.95 * LRV_SCALE).toFixed(3)} ${(0.62 * LRV_SCALE).toFixed(3)} ${(0.34 * LRV_SCALE).toFixed(3)}">
        <inertial pos="0 0 0" mass="2" diaginertia="0.02 0.02 0.01"/>
        <joint name="lrv_str_fl" type="hinge" axis="0 0 1" limited="true" range="-0.7 0.7" damping="2"/>
        <body name="lrv_whl_fl">
          <joint name="lrv_drv_fl" type="hinge" axis="0 1 0" damping="0.35" armature="0.08"/>
          <geom name="lrv_g_fl" type="sphere" size="${(0.37 * LRV_SCALE).toFixed(3)}" mass="11" friction="1.05 0.006 0.02" solref="0.025 1.2" solimp="0.92 0.97 0.002" rgba="0.15 0.15 0.15 0"/>
        </body>
      </body>
      <body name="lrv_str_fr" pos="${(0.95 * LRV_SCALE).toFixed(3)} ${(-0.62 * LRV_SCALE).toFixed(3)} ${(0.34 * LRV_SCALE).toFixed(3)}">
        <inertial pos="0 0 0" mass="2" diaginertia="0.02 0.02 0.01"/>
        <joint name="lrv_str_fr" type="hinge" axis="0 0 1" limited="true" range="-0.7 0.7" damping="2"/>
        <body name="lrv_whl_fr">
          <joint name="lrv_drv_fr" type="hinge" axis="0 1 0" damping="0.35" armature="0.08"/>
          <geom name="lrv_g_fr" type="sphere" size="${(0.37 * LRV_SCALE).toFixed(3)}" mass="11" friction="1.05 0.006 0.02" solref="0.025 1.2" solimp="0.92 0.97 0.002" rgba="0.15 0.15 0.15 0"/>
        </body>
      </body>
      <body name="lrv_whl_rl" pos="${(-0.95 * LRV_SCALE).toFixed(3)} ${(0.62 * LRV_SCALE).toFixed(3)} ${(0.34 * LRV_SCALE).toFixed(3)}">
        <joint name="lrv_drv_rl" type="hinge" axis="0 1 0" damping="0.35" armature="0.08"/>
        <geom name="lrv_g_rl" type="sphere" size="${(0.37 * LRV_SCALE).toFixed(3)}" mass="11" friction="1.05 0.006 0.02" solref="0.025 1.2" solimp="0.92 0.97 0.002" rgba="0.15 0.15 0.15 0"/>
      </body>
      <body name="lrv_whl_rr" pos="${(-0.95 * LRV_SCALE).toFixed(3)} ${(-0.62 * LRV_SCALE).toFixed(3)} ${(0.34 * LRV_SCALE).toFixed(3)}">
        <joint name="lrv_drv_rr" type="hinge" axis="0 1 0" damping="0.35" armature="0.08"/>
        <geom name="lrv_g_rr" type="sphere" size="${(0.37 * LRV_SCALE).toFixed(3)}" mass="11" friction="1.05 0.006 0.02" solref="0.025 1.2" solimp="0.92 0.97 0.002" rgba="0.15 0.15 0.15 0"/>
      </body>
    </body>
  </worldbody>
  <actuator>
    <motor name="drv_fl" joint="drv_fl"/>
    <motor name="drv_fr" joint="drv_fr"/>
    <motor name="drv_ml" joint="drv_ml"/>
    <motor name="drv_mr" joint="drv_mr"/>
    <motor name="drv_rl" joint="drv_rl"/>
    <motor name="drv_rr" joint="drv_rr"/>
    <motor name="lrv_drv_fl" joint="lrv_drv_fl" gear="58"/>
    <motor name="lrv_drv_fr" joint="lrv_drv_fr" gear="58"/>
    <motor name="lrv_drv_rl" joint="lrv_drv_rl" gear="58"/>
    <motor name="lrv_drv_rr" joint="lrv_drv_rr" gear="58"/>
  </actuator>
  <sensor>
    <framepos name="rover_pos" objtype="body" objname="rover"/>
    <framelinvel name="rover_vel" objtype="body" objname="rover"/>
    <framequat name="rover_quat" objtype="body" objname="rover"/>
    <framezaxis name="rover_up" objtype="body" objname="rover"/>
    <framexaxis name="rover_fwd" objtype="body" objname="rover"/>
    <gyro name="rover_gyro" site="imu"/>
  </sensor>
</mujoco>`;
}
