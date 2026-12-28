# Tunnel walk

A 3D browser horror and exploration game in a single HTML file. Walk the grey hub hall and pick one of five doors:

1. **The yellow rooms**: a maze hunted by *It*, leading on to **the red rooms**, where you collect two keys, a crowbar and a key card while wreaths chase you.
2. **The pool rooms**: turn 8 valves to drain the big pool while the Undertow guards the water. That opens **the dark pool rooms**, where the blind Lurker hunts by sound.
3. **The Green Hills**: a sunny open world with houses, sweetwater to keep your sanity up, and night grins after dark. Head for the giant tunnel.
4. **The Playhouse**: a two-floor playroom. Find the crowbar and the key, hold them with 1 and 2, and open the boarded front door while the Guests roam.
5. **Door 000, Run**: a first-person chase down a red hospital hallway, leaping and ducking obstacles with the Grin behind you.

## Play

Open `tunnelWalk.html` in a browser. It needs an internet connection the first time, to load three.js and the fonts from a CDN.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | W A S D or arrow keys | Joystick (bottom left) |
| Sprint | Shift | SPRINT (tap on or off) |
| Jump / Crouch | Space / C | JUMP / CROUCH |
| Throw a stone (pool rooms) | Q | THROW |
| Look back (Run) | E | LOOK BACK |
| Look around (Hills, Playhouse) | A/D or drag the mouse | Drag a finger on the view |
| Interact (doors, beds, items, switches) | Click | Tap |
| Hold the crowbar / key (Playhouse) | 1 / 2 | Tap the inventory slot |

## Tech

Plain HTML, CSS and JavaScript with [three.js r128](https://threejs.org/). All sound and music is generated live with the Web Audio API, and all textures are drawn in code, so there are no image or audio files.
