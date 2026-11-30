# webm-viewer

List webm from a folder and expose various routes

- `/random`: returns a random webm
- `/id`: returns the name of random webm
- `/[webm]`: returns a specific webm
- `/viewer`: client side viewer with quick refresh
- `/wall`: a wall of clips that rearranges itself as clips end
- `/vr`: a curved wall of clips around you, for a WebXR headset

### /vr

Rows of clips sit on a curved wall around you. Each panel takes the shape of its
video and gets a new clip when its clip ends. Gifs are skipped (they can't be
played onto a video texture). Panels out of view are paused.

Set the size with the steppers next to **ENTER VR**, or with `?rows=6&cols=8`
(up to 8 × 24). Face where you want the wall before you enter VR.

| Input                      | Action                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| Point at a panel           | Highlight it                                                           |
| Trigger / pinch on a panel | Toggle its sound (one panel at a time)                                 |
| A / X on a panel           | Skip to a new clip                                                     |
| Grip                       | Recenter the wall on where you're looking (left / right and up / down) |
| Thumbstick up / down       | Push the wall away / pull it closer                                    |

Without a headset: drag to look around, click or tap for sound, right-click to
skip.

WebXR needs HTTPS. To try `/vr` from a headset against the dev server, run
`VR_HTTPS=1 deno task dev`, open the Network URL it prints, and accept the
self-signed cert warning.

### Usage

Update the file .env with the path of a folder with multiple webm.

Start the project:

```
deno task dev
```

This will watch the project directory and restart as necessary.
