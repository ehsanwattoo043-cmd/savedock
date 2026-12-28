# SaveDock — Universal Link Downloader

A clean, premium, bilingual (**English & Urdu RTL**) web app for downloading direct videos, images (with resize & JPG/PNG/WebP conversion), audio, PDFs, documents, archives, and webpage media from any public URL.

## Run Locally

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

## Deploy Live (Public Domain)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ehsanwattoo043-cmd/savedock)

1. Push `/home/antigravity/savedock` to a GitHub repository (`https://github.com/ehsanwattoo043-cmd/savedock`).
2. Click **Deploy to Render** above (uses the included `Dockerfile` and `render.yaml` on the free tier), or deploy on **Railway**, **Fly.io**, or any Docker VPS.
3. Connect your custom domain (e.g. `savedock.com`) with HTTPS enabled.

## Connect Google AdSense

1. Apply for Google AdSense using your live custom domain.
2. Open `static/js/config.js`:
   - Set `adsense.enabled = true`
   - Set `adsense.clientId = "ca-pub-YOUR_PUBLISHER_ID"`
   - Replace `topBanner`, `midBanner`, `bottomBanner` with your real AdSense Ad Unit Slot IDs.
3. Update the `/ads.txt` endpoint in `app/main.py` with:
   ```
   google.com, pub-YOUR_PUBLISHER_ID, DIRECT, f08c47fec0942fa0
   ```
4. Update `contactEmail` in `static/js/config.js` to your real support/DMCA email address.

## Important Google AdSense & Copyright Note

SaveDock ships with `/about`, `/privacy`, `/terms`, `/dmca`, `/contact`, `/robots.txt`, `/ads.txt`, and `/sitemap.xml`. Keep these pages live and accurate. Note that Google AdSense policies restrict monetization on sites that facilitate unauthorized downloading of copyrighted content (such as platforms whose terms forbid downloading). Position and operate your live site in compliance with copyright law and DMCA takedown rules.
