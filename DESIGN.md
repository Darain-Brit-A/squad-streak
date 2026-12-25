# Design: the running track

Today is a race. Every friend has a lane, so whoever is behind is plainly behind.

## Colour
Tokens live in `src/styles.css`, with light and dark values.
- `--track` brick red: lanes, penalties that are open, missed days.
- `--bib` yellow: you, the heckle button, the active tab, focus.
- `--infield` green: done.
- `--chalk` ground, `--ink` text, `--night` for the nav and the taunt bar.

## Type
Barlow Condensed for headlines, numbers, buttons and tabs. Barlow for everything else. Both are bundled, nothing loads from a font service.

## Rules
- Lists (tasks, feed, standings, members) are ruled rows like lanes. Boxes are for penalties and forms.
- The feed is grouped by day. It shows only reactions someone used; "React" opens the rest.
- Each screen opens with one headline that says who or what needs attention.
- A runner's position is their progress across due tasks, part-done ones included. Not checked in is the start line.
- Dashed trail means still running, solid means finished. The count is always written too.
- Emoji are only people's avatars, task pictures and reactions. Interface icons come from `src/components/icons.tsx`.
- Buttons are 44px or taller. Motion is a runner sliding when they really move and a small press on buttons; both stop under reduced motion.
- Headlines have no full stop. Controls use words, not symbols or emoji.
- Voice: friends teasing you. Loud and a bit dramatic, never cruel.
