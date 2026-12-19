# Capturing a synthetic classroom

[Original Playwright captures](screens/) · [Compositions](showcase/) · [Verification](../../docs/reports/SPRINT.md)

Use a disposable development database with the API on port 8000, the production web build on port 3000, and the materials worker running. Install Chromium with `pnpm exec playwright install chromium` in `frontend`. The scripts use the development invite by default. Keep overrides in the local environment.

1. From the repository root run `python scripts/seed_test_data.py` with backend dependencies installed. It imports the Bernoulli transcript, submits six PDFs and runs five groups of 24 WebSocket clients.
2. While the students are active, get a group lecture UUID and join code from the local professor room. Set `README_LIVE_ID` and `README_JOIN_CODE` in another terminal. From `frontend`, run `node scripts/capture-readme-live.mjs`. The featured capture waits for elevated activity in group 1. Use the same SEED_PROFESSOR_NAME across scripts. Timings, codes and signal counts will vary.
3. After the seed finishes, run `node scripts/capture-readme-static.mjs` and `node scripts/capture-readme-post.mjs` from `frontend`. The latter creates a separate transcript-backed lecture, records a real Signal and opens Replay and study cards.
4. Run `node scripts/compose-showcase.mjs` from the same folder. It frames captures in Chromium with the bundled Geologica font. The raw directory defaults to `brand/readme/raw`. Review the selected captures before copying them to `screens`. For a rebuild from committed originals set `README_SHOT_DIR=../brand/readme/screens` instead.

All classroom data are synthetic. The interface and course content are Russian. For the cited Axiom capture, set README_REQUIRE_LIVE=1 and configure DeepSeek only on the API using a process secret. The study card used the transcript template. The social previews are local assets. Changing GitHub repository settings is a separate owner action.
