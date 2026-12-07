# HelionX

HelionX is a browser lunar driving trainer. It puts a Perseverance-class rover and an original lunar rover on one cratered field so you can drive them, run short command sequences, and record mobility tests.

It is a personal project. It is not NASA flight software, not a ROS 2 stack, and not a prediction of a real traverse.

Open it in the browser. No install. Press **Start**.

https://helion-x.vercel.app

![Perseverance on the field](docs/day.png)

## Stack

| Piece | Software |
| --- | --- |
| App | TypeScript, React, Vite |
| Graphics | Three.js |
| Physics | MuJoCo 3.16, official WebAssembly build |
| Perseverance mesh | NASA/JPL-Caltech public URDF, release URS307049 |
| Lunar rover | Original model in this repo. NASA does not publish an LRV URDF |
| Command window | A small Python and C++ subset parsed in the page. It is not CPython and not a C++ compiler |

The scene starts at lunar gravity, 1.62 m/s². A Perseverance test switches that run to 3.71 m/s² on this same terrain. That is not a Mars prediction. Published Perseverance mass is 1,025 kg. The split across links, and the inertias, are trainer choices. Perseverance power on screen is an MMRTG-style 110 W source, not solar charging.

A flight Perseverance traverse is about 0.042 m/s. Manual drive is faster so you can cross the field: Slow 0.20 m/s, Cruise 0.60 m/s, Fast 1.00 m/s.

## Install

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:8080 and press **Start**.

## Drive

| Input | Action |
| --- | --- |
| W / S | Drive / reverse. Releasing coasts, then stops |
| A / D | Steer |
| L or the vehicle button | Switch between Perseverance and the lunar rover |
| C | Camera: chase, orbit, mast |
| N or DAY / NIGHT | Lights follow the rover you are driving |
| Front, Sides, Rear | Lamps for the rover you are driving |
| Slow, Cruise, Fast | Manual speed cap |
| Scroll | Zoom the chase camera |

Perseverance holds about 1.5 m off landed hardware and the other rover. Rocks do not stop it. On a challenge it replans around hardware.

## Tests

**TEST** is separate from the methods note. Pick a direction, a speed, a run length, and a friction, then start a case. The run holds for 3 seconds, then drives for the time you picked.

| Control | Choices |
| --- | --- |
| Direction | Forward, Reverse |
| Speed | 0.04, 0.15, 0.40, 0.80 m/s. 0.04 is the flight traverse rate |
| Timer | 5, 10, 15, 30, 45, 60 seconds |
| Friction | μ 0.95 or μ 0.50 |

| Test | What it does |
| --- | --- |
| Heading hold | Flat ground, stay on a line |
| Rim climb | From the crater floor, up and out |
| Turn in place | Flat ground, yaw |
| Throttle cut | Power for half the timer, then coast |
| Rock climb | Flat ground, a line of stones |
| Record while I drive | Samples the rover you are driving |

Saved runs stay in this browser. You can compare two runs and download a CSV. Path, speed, pitch, roll, slip, and the rocker and bogie angles are read from the simulation. Watt-hours are a trainer power map, not a motor measurement. Do not quote them as flight numbers.

![Model tests](docs/tests.png)

![A saved turn-in-place run](docs/test-result.png)

## Code lab

Open **Code**. Switch the tab between Python and C++. Both languages call the same functions:

```text
vehicle("perseverance")   or vehicle("lrv")
speed(0.45)
drive(8)                  meters
turn(90)                  degrees, left is positive
goto(40, 16)              meters from the pad
```

`for` loops are supported, with a 4-space indent in Python. RUN drives the rover named in `vehicle()` and moves the camera to it. Switching vehicles with L does not move a program onto the other rover.

![Code lab](docs/code.png)

## Challenges

Press **Code**, then pick 1–9, then **START**. Challenge 1 writes the route and drives it. Challenges 2–9 only list the pole coordinates. You write the `goto` lines and press **RUN**. A pole scores only in order, 1 then 2 then 3, and only while that program is running. Inside 2.6 m counts. Manual driving does not score.

| # | Name |
| --- | --- |
| 1 | First traverse |
| 2 | Crater floors |
| 3 | Hardware park |
| 4 | West range |
| 5 | North line |
| 6 | South bowls |
| 7 | East traverse |
| 8 | Full tour |
| 9 | Nine poles |

## Night

![Lights on](docs/night.png)

![Mast camera](docs/mast.png)

![Earth over the field](docs/earth.png)

## Lunar rover

![Lunar rover](docs/lunar-rover.png)

The lunar rover is this project's vehicle. It is not the Apollo LRV, and its mass is not Apollo's 210 kg.

## License

Original code and the original lunar rover model are under the MIT License. See [LICENSE](LICENSE).

MuJoCo is Apache-2.0, Copyright DeepMind Technologies Limited. See [MuJoCo](https://github.com/google-deepmind/mujoco).

The Perseverance meshes in `public/models/m2020/` are NASA/JPL-Caltech, from [nasa-jpl/m2020-urdf-models](https://github.com/nasa-jpl/m2020-urdf-models), release URS307049. Credit NASA/JPL-Caltech. Rover modeling and texturing by Zareh Gorjian. Those files stay under that credit. They are not covered by the MIT license on this repo.

The Apollo Lunar Module mesh is a NASA 3D Resources model. Surveyor, ALSEP, and the retroreflector in the hardware park are original stand-ins, not the real articles, and they are not at their real coordinates.
