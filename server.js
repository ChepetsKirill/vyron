require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { Client, GatewayIntentBits } = require("discord.js");
const OpenAI = require("openai");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, "data");
const LINKS_FILE = path.join(DATA_DIR, "links.json");

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(LINKS_FILE)) fs.writeFileSync(LINKS_FILE, "[]");

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

function readLinks() {
  try { return JSON.parse(fs.readFileSync(LINKS_FILE, "utf8")); }
  catch { return []; }
}
function writeLinks(links) {
  fs.writeFileSync(LINKS_FILE, JSON.stringify(links, null, 2));
}
function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) return res.status(503).json({ error: "Set ADMIN_TOKEN in your environment first." });
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Admin token missing or incorrect." });
  }
  next();
}

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

let discordClient = null;
let discordReady = false;
if (process.env.DISCORD_BOT_TOKEN) {
  discordClient = new Client({ intents: [GatewayIntentBits.Guilds] });
  discordClient.once("ready", () => {
    discordReady = true;
    console.log(`Discord bot connected as ${discordClient.user.tag}`);
  });
  discordClient.on("error", err => console.error("Discord client error:", err.message));
  discordClient.login(process.env.DISCORD_BOT_TOKEN).catch(err => {
    console.error("Discord login failed:", err.message);
  });
}

app.get("/api/status", (_req, res) => {
  res.json({
    app: "VYRON",
    aiConfigured: Boolean(openai),
    discordConfigured: Boolean(discordClient),
    discordReady
  });
});

app.post("/api/chat", requireAdmin, async (req, res) => {
  try {
    if (!openai) return res.status(503).json({ error: "AI is not configured. Add OPENAI_API_KEY on the server." });
    const message = String(req.body.message || "").trim();
    if (!message || message.length > 6000) return res.status(400).json({ error: "Enter a message (max 6,000 characters)." });
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [
        { role: "system", content: "You are VYRON's helpful AI assistant. Be clear, accurate, and concise." },
        { role: "user", content: message }
      ]
    });
    res.json({ reply: completion.choices[0]?.message?.content || "No response received." });
  } catch (err) {
    console.error("AI request failed:", err.message);
    res.status(500).json({ error: "The AI request failed. Check the server logs and API configuration." });
  }
});

app.get("/api/links", requireAdmin, (_req, res) => {
  res.json(readLinks().map(({ code, url, clicks, createdAt }) => ({ code, url, clicks, createdAt })));
});

app.post("/api/links", requireAdmin, (req, res) => {
  const url = String(req.body.url || "").trim();
  let parsed;
  try { parsed = new URL(url); } catch { return res.status(400).json({ error: "Enter a valid URL." }); }
  if (!["http:", "https:"].includes(parsed.protocol)) return res.status(400).json({ error: "Only http and https links are supported." });

  const requested = String(req.body.alias || "").trim().toLowerCase();
  const code = requested || crypto.randomBytes(4).toString("hex");
  if (!/^[a-z0-9_-]{3,30}$/.test(code)) return res.status(400).json({ error: "Alias must be 3–30 characters: letters, numbers, _ or -." });
  const links = readLinks();
  if (links.some(link => link.code === code)) return res.status(409).json({ error: "That alias is already in use." });
  const item = { code, url: parsed.toString(), clicks: 0, createdAt: new Date().toISOString() };
  links.unshift(item);
  writeLinks(links);
  res.status(201).json({ ...item, shortUrl: `${req.protocol}://${req.get("host")}/${code}` });
});

app.get("/:code", (req, res, next) => {
  if (["api", "favicon.ico"].includes(req.params.code)) return next();
  const links = readLinks();
  const link = links.find(item => item.code === req.params.code);
  if (!link) return next();
  link.clicks += 1;
  writeLinks(links);
  res.redirect(302, link.url);
});

app.post("/api/discord/send", requireAdmin, async (req, res) => {
  try {
    if (!discordClient || !discordReady) return res.status(503).json({ error: "Discord bot is not connected. Check DISCORD_BOT_TOKEN." });
    const channelId = String(req.body.channelId || process.env.DISCORD_DEFAULT_CHANNEL_ID || "").trim();
    const message = String(req.body.message || "").trim();
    if (!channelId) return res.status(400).json({ error: "Enter a Discord channel ID or configure the default channel." });
    if (!message || message.length > 1900) return res.status(400).json({ error: "Message must be 1–1,900 characters." });
    const channel = await discordClient.channels.fetch(channelId);
    if (!channel || !channel.isTextBased() || typeof channel.send !== "function") {
      return res.status(400).json({ error: "That channel cannot receive messages, or the bot cannot access it." });
    }
    await channel.send({ content: message, allowedMentions: { parse: [] } });
    res.json({ sent: true });
  } catch (err) {
    console.error("Discord send failed:", err.message);
    res.status(500).json({ error: "Could not send the Discord message. Check the bot's channel permissions and channel ID." });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

app.listen(PORT, () => console.log(`VYRON is running on port ${PORT}`));
