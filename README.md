# HelionX

HelionX is a browser lunar driving trainer. It puts a Perseverance rover and an original Apollo-style lunar rover on one cratered field, at lunar gravity, so you can drive them and send short command sequences.

It is a personal project. It is not NASA flight software, not a ROS 2 stack, and not an entry for the NASA Deep Space Autonomous Robotics Challenge.

## Stack

| Piece | Software |
| --- | --- |
| App | TypeScript, React, Vite |
| Graphics | Three.js |
| Physics | MuJoCo 3.16, official WebAssembly build (`@mujoco/mujoco`) |
| Perseverance mesh | NASA/JPL-Caltech public URDF, release URS307049 |
| Lunar rover | Original model in this repo. NASA does not publish an LRV URDF |
| Command window | A small Python and C++ subset parsed in the page. It is not CPython and not a C++ compiler |

The scene gravity is lunar, 1.62 m/s². A Perseverance test switches that run to 3.71 m/s² on this same terrain. That is not a Mars prediction. A flight Perseverance traverse is about 0.042 m/s, and the Apollo LRV about 0.05 m/s. The trainer drives faster than that. The on-screen methods note says which numbers are published and which are trainer choices.

## Install

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the URL Vite prints (port 8080) and press **Start**.

## Drive

| Input | Action |
| --- | --- |
| W / S or stick | Drive / reverse. Releasing coasts, then stops |
| A / D | Steer |
| L or the vehicle button | Switch between Perseverance and the lunar rover |
| C | Camera: chase, orbit, mast |
| N | Day / night. Lights follow the rover you are driving |
| Front, Sides, Rear | Lamps for the rover you are driving |
| Scroll | Zoom the chase camera |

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

## Challenges

Press **Challenge**, then 1–9, then **START**. Challenge 1 writes the route and drives it. Challenges 2–9 only list the pole coordinates. You write the `goto` lines and press **RUN**. A pole scores only in order, 1 then 2 then 3, and only while that program is running. Inside 2.6 m counts. Manual driving does not score.

**TEST** is separate from the brief. Heading hold, rim climb, turn in place, and throttle cut each wait 3 seconds, then run. Pick **Forward** or **Reverse**, and slide friction **0.95** or **0.50**. The heading-hold pair is the sensitivity check. Each saved run downloads as CSV. The measured comparison is written on TEST and in the methods note after both forward heading holds exist. Saved runs stay in this browser.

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

Challenge 1 fills the editor. The methods note in the side panel is the guide for what each number means.

## Screenshots

![Perseverance on the field](screenshots/rover-day.png)

![Lunar rover](screenshots/lrv-final.png)

![Code lab](screenshots/code-python.jpg)

## License

Original code and the original lunar rover model are under the MIT License. See [LICENSE](LICENSE).

MuJoCo is Apache-2.0, Copyright DeepMind Technologies Limited. See [MuJoCo](https://github.com/google-deepmind/mujoco).

The Perseverance meshes in `public/models/m2020/` are NASA/JPL-Caltech, from [nasa-jpl/m2020-urdf-models](https://github.com/nasa-jpl/m2020-urdf-models), release URS307049. Credit NASA/JPL-Caltech. Rover modeling and texturing by Zareh Gorjian. That repository does not ship an Apache or MIT license, so those files stay under the NASA/JPL-Caltech credit. They are not covered by the MIT license on this repo.

The Apollo Lunar Module mesh is a NASA 3D Resources model. Surveyor, ALSEP, and the retroreflector in the hardware park are original stand-ins, not the real articles, and they are not at their real coordinates.
