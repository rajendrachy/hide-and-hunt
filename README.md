# HIDE & HUNT

## Run on your computer (Node 20+)
    npm install
    npm run build
    npm start          # http://localhost:2567
Tests: `npm test`

Phones on the same Wi-Fi can open `http://<computer-ip>:2567`, but installing to the home screen needs HTTPS.

## Put it online (HTTPS)
1. Upload this folder to a new GitHub repository.
2. On render.com choose New > Blueprint and pick the repository (`render.yaml` does the rest).
3. Open the https address on Android Chrome, then menu > Add to Home screen.

Check the host's current free-plan limits. Run a single server instance: rooms live in memory.
The Render blueprint creates only the web service. To keep accounts and login tokens, set `MONGODB_URI` to your MongoDB Atlas connection string in the Render service's Environment settings; `MONGODB_DB_NAME` defaults to `hide_and_hunt`. Never commit the connection string. Alternatively, set `DATABASE_URL` to PostgreSQL, which persists accounts, progression, friends, and chat. If neither variable is set, account records are temporary and disappear when the server restarts or sleeps. With MongoDB only, XP, cosmetics, friends, and chat remain temporary unless PostgreSQL is also configured.

The login token is saved in this device's browser storage and does not expire automatically. Clearing the app's storage or uninstalling it removes that saved login; users can sign in again with the same account instead of creating another one. Accounts that were already lost from temporary server memory cannot be recovered.

## How to play
- 2 to 10 players. One hunter, two when there are 6 or more.
- Survivors: collect 3 keys and repair 3 generators, then leave by the east end of the hall.
- Hold Use to repair or rescue. Stand still while holding.
- Hunter: catch survivors, search wardrobes, set traps. A third capture eliminates a survivor.
- Blackouts cut visibility now and then. In the final minute the hunter gets faster.
- A heartbeat and red edges mean the hunter is near.
- Desktop: WASD, click view (or drag / arrows) to look, Shift sprint, hold C to crouch quietly, Space jump, E use, Q ability, T trap. Mobile: hold the Crouch button.

## Minecraft Survival
Choose **Minecraft Survival** in map voting to start a separate, cooperative voxel-survival mode; the original Wildwood Survival map is unchanged. Each match gets a seeded, expanding grassland and forest, starts at daylight, and includes health and hunger, berry foraging, block mining and placing, and a block hotbar. Hunger drains slowly over one in-game day (three meals); gather berries to refill it. Gather wood and stone by mining, then use the crafting table to make a pickaxe, axe, or shovel. Tap **Blocks & Tools** to open or hide the inventory panel.

- Desktop: left-click a block to mine, right-click to place the selected block, and press 1–5 to select a block. Press E at the workbench or on berries.
- Mobile: use the Mine and Place buttons, tap a block slot to select it, and use the on-screen Interact button at the workbench or berries.
- All Survival maps default to a 30-minute match. The room host can choose 15, 30, 45, or 60 minutes in the lobby. Rotating co-op objectives award each player 5 bonus XP when completed.

This is the first playable milestone. Caves, weather, villages, creatures, additional game modes, and advanced crafting or machinery are not included yet.

## Friends
Registered accounts receive a unique 8-character friend code. Share it to receive friend requests; accepted friends can see online status and exchange private messages in the Friends panel. Online status is based on a recent in-game heartbeat and may take up to 45 seconds to expire after someone closes the game. PostgreSQL (`DATABASE_URL`) is required to keep friend codes, requests, friendships, and chat history across server restarts.

## Voices
Characters speak with the phone's text-to-speech. Survivors have a Talk button. Turn voices off in Settings.

## Not done yet
- Testing on real 2, 3 and 4 GB Android phones (frame rate, heat, memory, install).
- Decoy and flashlight.
- Recorded sound effects and music (current sounds are synthesised).
- Higher-detail character art (current models are procedural and detailed, but not photorealistic; test performance on real devices).
