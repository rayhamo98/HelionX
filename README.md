# HelionX

HelionX is a browser lunar mobility trainer. It puts a Perseverance-class rover and an original lunar rover on one cratered field, under lunar gravity, so the driving problem and a short command sequence can be studied in the same view.

It is a personal research trainer by Rimon Hamo. It is not NASA flight software, not a ROS 2 stack, and not an entry for a NASA challenge. The field is synthetic. It is not a LOLA tile and not a real landing site.

## What it is for

- Drive both vehicles on a heightfield at 1.62 m/s².
- Send the same traverse in a small Python subset or a small C++ subset.
- Run nine numbered challenges. Points count only in order, and only while a program is running.
- Read the surface map, the ride gauges on Perseverance, and the range to hardware left on the field.

## Stack

| Piece | What it is |
| --- | --- |
| Language | TypeScript |
| App | React 19, Vite |
| Graphics | Three.js |
| Physics | MuJoCo 3.16, official WebAssembly build (`@mujoco/mujoco`) |
| Perseverance mesh | NASA/JPL-Caltech public model, `nasa-jpl/m2020-urdf-models`, release URS307049 |
| Lunar rover | Original model in this repository. NASA does not publish an LRV URDF |
| Command window | A small Python and C++ subset parsed in the page. It is not CPython and not a C++ compiler |

Trainer speed is faster than a flight traverse, about 0.042 m/s for Perseverance and about 0.05 m/s for the lunar rover. The methods note inside the app says which numbers come from the public model and which are trainer choices.

## Run

Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the address Vite prints and press **Start**.

```bash
npm run build
npm run preview
```

## Drive

| Input | Action |
| --- | --- |
| W / S | Drive / reverse. Releasing coasts, then stops |
| A / D | Steer |
| L or the vehicle button | Perseverance or the lunar rover |
| C | Camera: chase, orbit, mast |
| N | Day / night. Lights follow the rover you are driving |
| G | Open or stow that rover's solar arrays |
| Front, Sides, Rear | Lamps for the rover you are driving |
| Scroll | Zoom the chase camera |
| Map | Surface chart. Drag to pan, scroll to zoom, click a site |

East is +x. North is +y. Both are meters from the pad.

## Code lab

Open **Code**. The same calls work in Python and C++.

```text
vehicle("perseverance")    or vehicle("lrv")
speed(0.45)
drive(8)                   meters
turn(90)                   degrees, left is positive
goto(14, 4)                meters east, north
goto("surveyor3")          named site, stops short of the hardware
east(12)  north(6)  south(6)  west(8)
follow()  stop()           lunar rover only
```

`for` loops are supported. In Python the body is indented four spaces. In C++ it is a counted `for` with braces. RUN drives the rover named by `vehicle()` and points the camera at it. Pressing L only changes the view.

Named sites on this field: `pad`, `flag`, `surveyor3`, `lm`, `lrv`, `alsep`, `retro`. Farther copies use `lrv_far`, `surveyor_far`, `alsep_north`, `alsep_east`, `lm_south`, `retro_far`.

## Challenges

Press **Challenge**, pick 1 to 9, then **START**.

Challenge 1 is the tutorial. START fills in the route and drives it. Challenges 2 to 9 list the pole coordinates and leave the editor empty. You write the `goto` lines, then press RUN. Points count only while that program is running, and only in order: pole 1, then 2, then 3. Manual driving does not score.

## Credit

Perseverance geometry and texture: NASA/JPL-Caltech, public URDF release URS307049. The URDF shipped zero inertias. Masses, wheel torque, and the trainer speed cap in this repository are filled in for the trainer. They are not flight values.

The lunar rover, the field, the command language, and the challenge set are original to this project.

## License

Apache License 2.0. Copyright 2026 Rimon Hamo. See [LICENSE](LICENSE).
