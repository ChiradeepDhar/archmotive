# Homepage motion

The headline remains “Practise the engineering decisions your current job never lets you make.”

The homepage always animates on the ordinary URL at every viewport size. This is an explicit product requirement: there are no Play, Pause or restart controls and no query parameter is needed. It does not change Windows or browser settings.

`SceneExperience.tsx` manages the incident chapters and visibility lifecycle. The hero automatically cycles through Run, Evidence and Replay every 6.5 seconds. Scrolling into an explanatory chapter keeps the scene aligned with that chapter. The three chapter buttons select content, rather than controlling playback.

`CssIncidentScene.tsx` is the primary 3D renderer. Geometry is built from six CSS faces with perspective and `preserve-3d`. The scene includes a floating service, spinning prism, orbital rings and satellites, a moving scan plane, continuous request cubes, a commit packet and floating seat markers. Rendering works without WebGL, external models, remote iframes or an additional MCP server.

The homepage uses violet, apricot and ice-blue graphics on pearl and lavender surfaces, with a separate dark palette. Its CSS variables are scoped to `.am-landing`; the practice workspace keeps its existing styling. Additional motion includes drifting background fields, floating labels, a moving concept ribbon, staggered section entrances and animated preview transitions.

Animation freezes internally when the scene is outside the viewport or the tab is hidden, then resumes automatically when visible. Component timers and observers are cleaned up on unmount. There is no WebGL attempt, startup error banner or static-diagram mode.

Preview: `http://127.0.0.1:4173/`. For visual checks, observe the hero for at least 15 seconds, inspect both light and dark themes and a narrow viewport, then navigate into the practice workspace and back. The headline and existing account gates should remain unchanged.
