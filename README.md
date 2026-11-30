# Rish Reads Reddit: podcast site

A static podcast player site made of plain HTML, CSS and JS. There's no build step and no backend. The page builds itself from `episodes.json`.

```
podcast-site/
├── index.html      page shell
├── styles.css      all styling
├── app.js          player + list logic
├── episodes.json   show info + every episode (edit this)
├── cover.jpg       square show artwork (1400×1400)
├── favicon.ico     browser tab icon (made from cover.jpg)
└── episodes/       the MP3 files
```

## Add an episode

1. Export the MP3 and copy it into `episodes/`. Use a lowercase, hyphenated name with no spaces, e.g. `ep04-my-new-story.mp3`.
2. Add an entry to the `episodes` array in `episodes.json`:

   ```json
   {
     "number": 4,
     "title": "My New Story",
     "description": "One or two sentences about the episode.",
     "date": "2026-12-06",
     "duration": 912,
     "file": "episodes/ep04-my-new-story.mp3"
   }
   ```

   - `date` is `YYYY-MM-DD`.
   - `duration` is in seconds. If you're not sure, a rough value is fine. The player reads the real length from the file once it loads.
   - Episodes are sorted by `number`. The highest number counts as the "latest" episode for the big green button.
3. Redeploy (see below).

To change the show name, description or author, edit the `show` block at the top of `episodes.json` and the `<title>` / meta tags in `index.html`. To change the artwork, replace `cover.jpg` with a square JPG (1400×1400 or larger is ideal). The header gradient picks up its color automatically.

## Preview locally

The page loads `episodes.json` with `fetch`, so it has to be served over HTTP. Double-clicking `index.html` won't work. From inside `podcast-site/`:

```
npx serve .
```

Then open the URL it prints. Use `serve` rather than `python -m http.server`, because Python's built-in server doesn't support HTTP range requests, so seeking in long episodes won't work properly there.

## Hosting on GitHub Pages (current setup)

This repo is published with GitHub Pages from the `main` branch, root folder. To update the live site, commit and push:

```
git add .
git commit -m "Add episode 4"
git push
```

The site updates within a minute or two. The empty `.nojekyll` file tells GitHub to serve the files as they are.

## Alternative: deploy to Vercel

From inside `podcast-site/`:

```
npm i -g vercel
vercel
vercel --prod
```

`vercel` creates a preview deployment and asks a few setup questions the first time. Accept the defaults: no framework, no build command, output directory `.`. `vercel --prod` publishes to your production URL. Vercel serves static files with range-request support, so seeking works there.

## Notes

- Listening positions, the last-played episode and the volume are saved in each listener's browser (`localStorage`). Nothing is sent anywhere.
- Lock-screen and headphone controls use the Media Session API (supported on Android Chrome, iOS Safari 15+ and desktop Chrome/Edge).
- Keyboard: <kbd>Space</kbd> play/pause, <kbd>←</kbd>/<kbd>→</kbd> skip 15 seconds.
