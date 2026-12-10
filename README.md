# Last Light

A physically traced fall into a black hole, and a flight through a wormhole, running live in your browser.

Every pixel is a ray of light followed backward through curved spacetime: bent by gravity, Doppler-shifted and redshifted the way general relativity says it must be.

**Try it:** https://abtx2323.github.io/last-light/

![A black hole with its accretion disk bent over and under the shadow](docs/hero.jpg)

## What you can do

### Black hole

- **Hover** on engines beside a non-spinning black hole with a glowing accretion disk. Drag to orbit and pinch to move closer. Readouts show the thrust needed to hold position, how slowly your clock runs, and how blue the starlight turns.
- **Cut your engines and fall.** The camera turns toward the edge of the shadow as you drop past the photon sphere, through the event horizon, and on to the singularity.
- **Watch yourself from the ship.** An inset shows the ship you left behind. Your beacon reddens, slows and freezes just above the horizon. The ship never sees you cross.
- **Choose the mass**: a 10-solar-mass black hole, Sagittarius A* or M87*. The picture is the same at every mass, but distances, clocks and tides change. From the horizon to the end takes about 70 microseconds, 29 seconds or 12 hours.
- **Fire engines** to escape at any point before the horizon. After it, the button reads "No way back".

![Falling past the photon sphere, with the ship's view in the corner](docs/fall.jpg)

### Wormhole

- **Orbit** a wormhole that looks like a crystal ball holding another universe's sky, ringed by our own stars bent around its throat.
- **Fly through.** The two skies trade places. On the far side are a ringed giant planet, a sun, a spiral galaxy and a nebula.
- **Look back** and your home universe, Milky Way and all, sits inside the ball behind you.

| Approaching | The far side | Looking back home |
| --- | --- | --- |
| ![The wormhole from outside](docs/wormhole.jpg) | ![A ringed planet in the other universe](docs/other-side.jpg) | ![Our universe inside the wormhole](docs/look-back.jpg) |

## Controls

| Input | What it does |
| --- | --- |
| Drag | Orbit; while falling or flying, look around |
| Pinch or scroll | Move closer; while falling or flying, zoom |
| Double-tap | Reset the view during a fall or flight |
| Space | Start the fall or flight, then pause |

Settings: black hole mass, Doppler (physical or softened), disk on or off, disk temperature, quality and sound. Sound is generated live; headphones help.

## The physics

- **Light paths.** Schwarzschild null geodesics are integrated in a flat 3D embedding with x″ = −(3/2) h² x / r⁵ (units where the horizon radius r_s = 1). This reproduces the exact photon orbit equation u″ + u = (3/2) u², using velocity Verlet with a step proportional to r.
- **Your frame.** The view direction in the observer's local frame becomes the ray's initial conditions for any radially moving observer with specific energy e and inward speed w: hovering (w = 0, e = √(1 − 1/r)) or falling freely from rest at r₀ (e = √(1 − 1/r₀)). The same formulas hold inside the horizon. There, photons with negative conserved energy would come from the past side of the eternal spacetime; they are drawn black, as for a hole formed by collapse.
- **Colour.** Every source is a blackbody, and its observed temperature is g times its emitted temperature. The shift g comes from the photon's conserved energy and angular momentum: for the Keplerian disk (Doppler beaming plus gravitational redshift), for starlight (aberration plus redshift), and for nebula emission lines (H-alpha, [O III]), whose wavelengths shift.
- **The fall.** An exact radial geodesic from rest, in its cycloid form. Schwarzschild time and the tortoise coordinate give the moment the ship receives each instant of your fall.
- **Wormhole.** The three-parameter wormhole of James, von Tunzelmann, Franklin and Thorne (2015): ds² = −dt² + dl² + r(l)² dΩ². Rays are traced in their orbital plane and mapped to whichever universe they end in.
- **Picture.** HDR rendering, bloom, automatic exposure and ACES tone mapping. Resolution adapts to keep the frame rate up.

## Simplified on purpose

- The black hole does not spin, and the disk is infinitely thin. Real disks shine in X-rays; the temperature is scaled down into visible light.
- The stars, Milky Way and nebulae are procedural, and the far universe is invented.
- Time is compressed far out and slowed near the end, so a fall takes about a minute. The readouts give the real times.
- The wormhole model has no time dilation. Holding a wormhole open would need exotic matter, and no one knows whether any exist.

## Run it

There is no build step and there are no dependencies: `index.html` holds the page and styles, and `app.js` holds the renderer, shaders, physics and sound. Serve the folder with any static server and open it in a browser that supports WebGL 2:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

The fonts load from Google Fonts; everything else is in the repository.

## Security

The page is static, collects nothing, and locks itself down with a Content Security Policy. See [SECURITY.md](SECURITY.md) for details and for how to report a problem privately.

## References

- O. James, E. von Tunzelmann, P. Franklin and K. S. Thorne, "Visualizing Interstellar's Wormhole", *American Journal of Physics* 83, 486 (2015).
- O. James, E. von Tunzelmann, P. Franklin and K. S. Thorne, "Gravitational lensing by spinning black holes in astrophysics, and in the movie Interstellar", *Classical and Quantum Gravity* 32, 065001 (2015).
- Riccardo Antonelli, [Starless](https://github.com/rantonels/starless), the source of the flat-space geodesic method.

## License

MIT. See [LICENSE](LICENSE).

Created with Claude Opus 5.5.
