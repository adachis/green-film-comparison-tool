# Prompt vs. Production

A calculator that compares making video with generative AI (Seedance 2.5, MiniMax H3) against shooting it conventionally, on CO2e, energy, water, and cost.

- `src/data.js` holds every factor, range, and source.
- `src/model.js` is the calculation engine (pure functions, runs in Node too).
- `src/app.js` wires the page.
- `src/index.html` and `src/styles.css` follow the Nature Design System.

Build with `python3 build.py`.  It writes two self-contained files:

- `dist/site/index.html` is the complete page to deploy on any static web server (live at https://pvp.logira.co once deployed).  Its only external requests are Google Fonts.
- `dist/index.html` is the same page without the document skeleton, for embedding in a host page.

Don't serve it behind a Content-Security-Policy that blocks inline scripts and styles.  If the server sets one, allow `'unsafe-inline'` for scripts and styles, plus `https://fonts.googleapis.com` and `https://fonts.gstatic.com`.

Check the engine from the command line:

```
node -e 'const M=require("./src/model.js"); console.log(M.perGeneratedSecond("seedance25","720p"))'
```

## On-page edit mode

Hold `Shift` for two seconds on any machine on the tailnet to open edit mode.  The page probes the tailnet edit server (`https://entropica.tailbf3956.ts.net:8444/ping`) and stays completely dormant anywhere else.  In edit mode, any block with a `data-ck` key becomes editable, unsaved edits auto-save as drafts in `localStorage`, and **Publish** sends changes to the edit server to rebuild, deploy, and commit.

### Copy keys

Every editable static block in `src/index.html` carries a unique `data-ck="<section>.<tag><n>"` attribute (generated with `tools/tag_copy.py`), and editable strings rendered from `src/data.js` in `src/app.js` carry `data-ck="data:<path>"`.  `python3 tools/check_copy_keys.py` checks that keys in `src/index.html` don't repeat, every qualifying static block has a key, and every `data:` path resolves to a string in `DATA`.  `build.py` runs `tools/check_copy_keys.py` first and stops if it fails.

### Running the edit server locally

Start a local server with `--dev` (which allows `http://127.0.0.1:*` and `http://localhost:*` origins) and build with `PVP_EDIT_ENDPOINT` pointed at it:

```
python3 editserver/pvp_edit.py --repo .. --docroot dist/site --port 8795 --dev
PVP_EDIT_ENDPOINT=http://127.0.0.1:8795 python3 build.py
python3 -m http.server 8000 --directory dist/site
```


### Deploying

On entropica, the checkout lives at `/home/pvp/src/green-film-comparison-tool` on `main`, and `pvp-edit.service` runs the edit server behind `tailscale serve --https=8444`.  To ship changes from GitHub, run `site/deploy/pvp-redeploy` as root (installed at `/usr/local/bin/pvp-redeploy`).  It takes the edit server's lock, rebases page edits that haven't reached GitHub onto `origin/main`, rebuilds, installs the page, and restarts the edit server.  A job on logira-omega pushes page edits from entropica to GitHub every 10 minutes.
