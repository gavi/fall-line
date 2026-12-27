# Fall Line

[Play in your browser](https://gavi.github.io/fall-line/) · [Download the standalone game](https://github.com/gavi/fall-line/releases/latest/download/Fall-Line.html)

Just an **Astra 6.3 take** on [Brandon Galang’s original idea](https://x.com/brandongalang/status/2135870746836742470). The tucks, carves and glove-down slides draw on [Loaded Boards’ *Let Go* on YouTube](https://www.youtube.com/watch?v=kkviQ41u0eQ).

[![A rider slides into a sunlit bend above the Pacific in Fall Line](src/cover.jpg)](https://gavi.github.io/fall-line/)

Race down Pacific Ridge, a fictional 2.4 km coastal road. Tuck on the straights, slide before tight bends and keep clear of oncoming traffic. A missed turn can send you over the cliff. The timer stops at the finish line or the first crash.

The browser renders the course in WebGPU, with a WebGL 2 fallback. Web Audio generates stereo sound as you ride. You can hear the two axles cross each road joint, the wheels scrub in a slide and a car pass on the left. Sound starts on your first ride. Press **M** to mute it. The game remembers your choice.

## Play

Open `dist/index.html` in a browser. For a local server, run `npm start` in this directory with Node.js installed, then open [the game](http://127.0.0.1:4173/). The built version needs no installed packages. The settings panel shows which renderer is active.

Choose **Start ride** to take control at 38 km/h. Gravity does the work. Stay to the right of the yellow lines. Short steering inputs work best. The first oncoming car arrives about seven seconds into a tucked run or eight seconds into a coast. A short right carve when the warning appears is usually enough to clear it. To try a speed check, hold a direction briefly, add **Space** and release it before the apex so the wheels can regain grip. The route preview highlights tight bends in red. When you approach one at speed, a turn arrow and suggested speed appear. There is a narrow strip of recoverable gravel. Cross it on the ocean side and the rider can fall all the way to the water. A bank, rail or car impact can send the rider back across the road.

To see the cliff fall immediately, hold **→** from the start. Watch the drop counter or press **R** to retry at any point. **Esc** returns to the title after a crash. Switch off **Oncoming traffic** under **Ride settings** for an empty road. The game records separate personal bests for the two modes.

| Control | Action |
| --- | --- |
| ← / → or A / D | Shift weight and carve |
| ↑ or W | Tuck to accelerate downhill |
| ↓ or S | Brake |
| Space | Slide, or start at the title screen |
| C | Cycle through chase, low and rider views |
| M | Toggle wind, wheels, traffic and impact sounds |
| Esc or P | Pause |
| R | Restart the descent |
| F | Toggle fullscreen where supported |

Touch controls appear during a run on small screens and touch devices. Hold more than one button to combine inputs. Settings and personal bests use browser storage when available. Solo rides pause when you switch away from the page.

### Tilt steering on a phone

Open the [HTTPS game](https://gavi.github.io/fall-line/) on your phone. In **Ride settings** or the race lobby, switch **Tilt steering** to **On** and allow motion access if asked. Hold the phone still in a comfortable position until the yellow dot appears. Lower the left or right edge to carve. Tap **Recenter** to change your neutral position. After rotating the screen, hold still briefly while the game recalibrates.

The arrows override tilt while held. You can still tuck, brake and slide by touch. Tilt is off on each new page load. Raw sensor readings stay on your device. If motion access is missing or denied, the touch controls keep working.

### Race a friend

1. Choose **Race a friend** and **Create room**. Use **Share invite** or **Copy invite link**, or send the eight-character code. Return to the room after sharing and leave the tab open.
2. Your friend opens the link and taps **Join race**, or pastes the code under **Race a friend** and taps **Join**.
3. Both riders tap **Ready to race**. Stay in the game during the countdown and descent. You wear white, your rival wears orange, and the distance between you appears above the road.
4. Finish first or stay on the road when your rival crashes. Tap **Rematch** on both screens to swap lanes and race again. **Leave race** or **Esc** exits the room.

If the host is still sharing, the invite retries briefly. If you are on different networks, keep both games open. After 4.5 seconds without a direct connection, the game automatically tries a relay. The room label shows **Relay** when it works. If neither path connects, the host can stay in the room while the guest taps **Rejoin race**. If the connection drops, the host can tap **Reopen room** and the guest can **Rejoin race** with the same code. This starts a fresh race. The tab remembers the room for up to 30 minutes after connecting so the host can reopen it after a reload. Choosing **Leave room** clears it. Switching apps while waiting for your friend to ready up clears your ready status.

Races use the same handling and traffic settings for both riders. You can pass through each other. A race cannot be paused and does not change your solo records. Leaving restores your solo settings.

Creating or joining a room uses [PeerJS Cloud](https://peerjs.com/client/getting-started) to connect over WebRTC. Only share the invite with someone you trust. A peer connection can reveal your IP address to the other rider. The game exchanges rider positions, poses, timing and race events. There is no account, camera or microphone. The live game can also send race updates through a Cloudflare Worker over secure WebSockets. The relay uses a random identifier per attempt, accepts two riders and expires after 30 minutes. It does not save race data. Both riders need version 1.1.2 or later for relay support. Solo mode works offline with the downloaded HTML.

### Hosting a relay

The Worker in `relay/` only accepts WebSockets from the configured game origin. Forks and self-hosted builds should set `GAME_ORIGIN` in `relay/wrangler.jsonc`, deploy with `npx wrangler deploy --config relay/wrangler.jsonc` and set `relayOrigin` in `src/pair.js` to the resulting `wss://` origin before building. Set it to an empty string for direct-only pairing. For a local test, run `npx wrangler dev --local --config relay/wrangler.jsonc --var GAME_ORIGIN:http://127.0.0.1:4173 --port 8753` and build with `ws://127.0.0.1:8753` as the relay origin. The game needs no Cloudflare credentials. The Worker limits connection attempts per IP address at each Cloudflare location and caps packets at 512 characters. Each rider can average 48 updates per second, with room for a burst of up to 360 when a stalled connection recovers.

## Handling

The model is tuned for play. The footage guided the poses and transitions. Mass, wheel grip, aerodynamics and road gradients are design choices. This is a simplified simulation, and the displayed corner speeds only apply to the game.

- The integrator runs at 120 Hz. It tracks course station, lateral offset, speed, velocity heading relative to the road, body lean and deck yaw relative to the direction of travel.
- Downhill acceleration depends on the road grade, bank and rider heading. Rolling resistance, carve losses, braking and quadratic aerodynamic drag oppose it. Effective drag area is 0.35 square metres upright and 0.235 in a tuck. The rider opens up to brake or slide. Gentle carves cost less speed than hard turns. For a faster arcade response, holding the tuck adds downhill acceleration as the rider lowers into position. It tapers off between 58 and 104 km/h. Braking, sliding or riding onto the shoulder cuts the extra pull. After a slide, hold the tuck as the wheels regain grip to build speed again.
- With the default settings, holding **W** from the start reaches about 70 km/h after two seconds and 86 km/h after four. Upright, steering in the right lane without tucking, the rider reaches about 50 km/h (31 mph) after four seconds and 58 km/h (36 mph) after fifteen. Speed can still fall when the grade eases and drag wins out. The speedometer shows tenths and the current downhill grade during a ride.
- Lean responds with a damped spring. Grip caps lateral acceleration. Steering assist anticipates bends and supplies some of the required turning force. At zero assist, yaw damping still stabilizes the board.
- During slides the deck swings across the direction of travel. Grip drops, wheels scrub speed, and the rider plants a glove. Gravel reduces grip. A crash ends the timed run and releases the board from the rider.
- In the settings panel, lower steering assist for more direct control. Reduce grip to make slides less effective, or raise air resistance to make tucking more important.

## Rider proportions

The rider is modeled on a 1.78 m standing adult before shoes and helmet. The 33 cm upper arms and 26 cm forearms use approximate segment ratios from [this University of Wisconsin design report, page 6](https://bmedesign.engr.wisc.edu/projects/f19/forearm_trainer/file/view/1a254163-3b9d-431a-afac-19448c4b02d5/Final%20Report.pdf#page=6). Shoulder width draws on [CDC anthropometric data](https://stacks.cdc.gov/view/cdc/224382/cdc_224382_DS1.pdf#page=5). These are design choices for one stylized adult. Two-bone inverse kinematics places the elbows and knees without stretching the limbs. The shirt and sleeves share one continuous surface. The rear glove trails by the hip and folds over the lower back in a tuck. The lead glove stays low near the front leg. In a slide, the inside glove plants while the opposite arm sweeps back. The rear heel lifts around the toe and the shoulders turn independently of the hips to plant a glove in a slide.

## Falls

The rider leaves the road with the current velocity and posture. The solver advances the body joints and deck at 120 Hz. Only the pelvis can rotate freely in world space. The knees and elbows bend on hinges. The shoulders, hips, neck, spine, wrists and ankles have local angle and speed limits. The rider reaches out on losing balance and reacts to the approach of the surface, impact and airflow. Joint springs, contact impulses, gravity and drag determine the motion. The board moves independently. These limits and reflexes are tuned for animation and gameplay. The collision surface uses the same triangles as the rendered road and cliffs. The camera follows the tumble until the rider stops or reaches water, with a 32-second simulation limit. Impacts use simplified shapes. Decorative vegetation and small roadside props have no collision shapes.

## Develop

Use Node.js 22 or newer. Run `npm ci` and `npm run build` to regenerate the standalone HTML, then `npm start` to serve it. Set the PORT environment variable to choose a different local port. Run `npm test` for the handling, geometry, audio, tilt and race checks.

GitHub Actions tests and builds each pull request. A successful build on `main` publishes `dist/` to GitHub Pages. The game and all its assets fit in `dist/index.html`. The separate cover image is for link previews.

| File | Role |
| --- | --- |
| src/ride.js | Fixed-step dynamics and tuning defaults |
| src/articulation.js | Joint limits, muscle response, inertia and contact impulses |
| src/fall.js | Board release, terrain contacts and crash camera |
| src/terrain.js | Roadside profiles, guardrail locations and collision triangles |
| src/traffic.js | Vehicle geometry, position and collision checks |
| src/road.js | Centerline, grade, banking and turn data |
| src/world.js, src/mesh.js | Procedural coastal scenery and mesh construction |
| src/vegetation.js | Coastal trees, branching, leaf clusters, scrub, grasses and wildflowers |
| src/pair.js, relay/ | Direct WebRTC pairing and the optional two-rider WebSocket fallback |
| src/race.js | Invite rooms, synchronized countdown, remote rider interpolation and results |
| src/tilt.js | Motion permission, screen orientation, calibration and steering input |
| src/pose.js | Shared dimensions, stance and two-bone inverse kinematics |
| src/rider.js | Rider geometry, clothing, pose transition, deck and wheels |
| src/quality.js | Touch device detection and adaptive render resolution |
| src/renderer.js, src/shader.js | Native WebGPU pipelines, WGSL shading and WebGL 2 fallback |
| src/materials.js, src/assets | Local images, vegetation masks and texture upload |
| src/finish.js | Speed-dependent blur, bloom and color grading |
| src/main.js | Camera, input, game loop, HUD and local records |
| src/audio.js | Stereo wind, wheel and slide noise, traffic, impacts and splashes |
| src/index.html, src/ui.css | Responsive interface and controls |

The game tries WebGPU first on phones and desktops. Look for **WebGPU · Mobile** or **WebGL 2 · Mobile** in **Ride settings** on your phone. The mobile renderer adjusts resolution to frame times, draws directly to the screen with a single sample and keeps directional shadows. It uses lighter riding meshes, a shorter scenery draw distance and smaller textures. These changes leave the 120 Hz physics and shared traffic schedule intact. Add `?mobile` to test this renderer on desktop.

On desktop, WebGPU renders filtered directional shadows and a four-sample HDR scene. Two reduced-resolution passes extract highlights and scatter sunlight through gaps in the trees. The final pass applies contact shading from the depth field, peripheral blur, bloom and highlight compression. WebGL 2 uses simpler lighting effects at standard dynamic range. The optional `?gl2` query forces the fallback for testing. The build embeds gl-matrix, PeerJS and its dependencies, Barlow, Barlow Condensed, Inter and their license notices in the HTML.

## Materials

The sky and surface textures come from Poly Haven (CC0). The bundled files are resized or converted versions for the game. See the [Poly Haven license](https://polyhaven.com/license).

- [Asphalt 02](https://polyhaven.com/a/asphalt_02)
- [Rock Face 03](https://polyhaven.com/a/rock_face_03)
- [Withered Grass](https://polyhaven.com/a/withered_grass)
- [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock)
- [Evening Road 01 Pure Sky](https://polyhaven.com/a/evening_road_01_puresky)
