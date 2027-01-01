# VYRON Starter

A small, deployable starting point for VYRON. It includes:
- Dashboard with AI and Discord connection status
- AI chat through a server-side OpenAI API key
- LinkShort with optional custom aliases and click counts
- Discord bot connection and channel message sending

This is a starter version, not the finished full VYRON vision. It does not yet include Discord role/channel administration, scheduled posts, user accounts, or advanced analytics.

## What you need

- A GitHub account and a repository for VYRON
- A hosting service that can run a Node.js server (GitHub Pages alone cannot run this backend)
- A Discord application/bot that you are allowed to add to your server
- Optional: an OpenAI API key for AI chat

Ask a parent/guardian or the server owner/admin to help with account permissions, billing, and adding the bot if needed.

## Step 1 — Upload to GitHub

1. Download and unzip `vyron-starter.zip`.
2. Open your GitHub repository.
3. Choose **Add file → Upload files**.
4. Upload the contents of the unzipped `vyron-starter` folder (not the ZIP itself).
5. Commit the files to the repository.

## Step 2 — Create the Discord bot

1. Open the Discord Developer Portal: https://discord.com/developers/applications
2. Create an application named `VYRON`.
3. Open **Bot** and create/reset the bot token. Copy it once and keep it private.
4. Open **OAuth2 → URL Generator**. Select the `bot` scope.
5. Under bot permissions, select only **View Channels** and **Send Messages** for this starter.
6. Open the generated invite URL and add the bot to a server where you have permission. A server owner/admin may need to approve this.
7. In Discord, enable Developer Mode in **User Settings → Advanced**, then use the channel context menu to copy the channel ID.
8. Make sure the bot can view and send messages in that channel.

Never share the bot token or put it in a public GitHub file.

## Step 3 — Deploy the app

Use a Node.js hosting provider that supports persistent disks or persistent storage. The short-link database is stored in `data/links.json`; without persistent storage, links may be lost when the host restarts or redeploys.

1. Create a new Node.js web service with your GitHub repository.
2. Build command: `npm install`
3. Start command: `npm start`
4. Use Node.js 20 or newer.
5. Add the environment variables below in the host's private Environment/Secrets settings.

Required:
- `ADMIN_TOKEN`: a long, unique secret. Do not reuse your GitHub or Discord password.
- `PORT`: usually provided automatically by the host; leave it unset if your host supplies it.

Optional for AI:
- `OPENAI_API_KEY`: your API key
- `OPENAI_MODEL`: defaults to `gpt-4o-mini`

Optional for Discord:
- `DISCORD_BOT_TOKEN`: your bot token
- `DISCORD_DEFAULT_CHANNEL_ID`: default channel ID (you can also enter a channel ID in the app)

Do not commit `.env` or paste secrets into the browser UI except the VYRON `ADMIN_TOKEN` when using the protected app controls.

## Step 4 — Test it

1. Open your deployed app URL.
2. Go to **AI Chat**, enter the `ADMIN_TOKEN`, and send a test message (requires the AI key).
3. Go to **LinkShort**, enter the token, and create a short link.
4. Go to **Discord Hub**, enter the token and a channel ID, then send a test message.

## Run locally (optional)

Install Node.js 20+, then in the project folder run:

```bash
npm install
```

Copy `.env.example` to `.env`, fill in your settings, then run:

```bash
npm start
```

Open http://localhost:3000.

## Security notes

- Keep `.env`, Discord bot tokens, and AI keys private.
- Use a strong random `ADMIN_TOKEN`.
- This starter has one shared admin token, not individual user accounts.
- The bot only sends messages. It does not have permission code for managing roles, members, or channels.
- Do not expose the app publicly until you have set `ADMIN_TOKEN`.
- Add authentication, rate limiting, persistent database storage, and backups before using this for a larger community.
