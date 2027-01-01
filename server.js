
require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const QRCode = require("qrcode");

const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  AttachmentBuilder,
  ChannelType
} = require("discord.js");

const OpenAI = require("openai");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, "data");
const LINKS_FILE = path.join(DATA_DIR, "links.json");

fs.mkdirSync(DATA_DIR, { recursive: true });

if (!fs.existsSync(LINKS_FILE)) {
  fs.writeFileSync(LINKS_FILE, "[]");
}

app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "public")));

function readLinks() {
  try {
    return JSON.parse(fs.readFileSync(LINKS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function writeLinks(links) {
  fs.writeFileSync(LINKS_FILE, JSON.stringify(links, null, 2));
}

function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_TOKEN;

  if (!expected) {
    return res.status(503).json({
      error: "Set ADMIN_TOKEN in your environment first."
    });
  }

  const supplied = (req.headers.authorization || "")
    .replace(/^Bearer\s+/i, "");

  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({
      error: "Admin token missing or incorrect."
    });
  }

  next();
}

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

let discordClient = null;
let discordReady = false;
let maintenanceMode = false;
const startedAt = Date.now();

function getAdminIds() {
  return (process.env.DISCORD_ADMIN_IDS || "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean);
}

function isAdmin(interaction) {
  return getAdminIds().includes(interaction.user.id);
}

async function requireDiscordAdmin(interaction) {
  if (isAdmin(interaction)) return true;

  await interaction.reply({
    content: "You are not authorized to use this command.",
    ephemeral: true
  });

  return false;
}

function makeEmbed(title, description) {
  return new EmbedBuilder()
    .setColor(0x7665ff)
    .setTitle(title)
    .setDescription(description)
    .setFooter({ text: "VYRON Control Center" })
    .setTimestamp();
}

// --------------------------------------------------
// SLASH COMMANDS
// --------------------------------------------------

const commands = [
  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show the complete VYRON command guide"),

  new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check VYRON response time"),

  new SlashCommandBuilder()
    .setName("info")
    .setDescription("Show detailed Discord server information"),

  new SlashCommandBuilder()
    .setName("botstatus")
    .setDescription("Show VYRON bot status and uptime"),

  new SlashCommandBuilder()
    .setName("links")
    .setDescription("Show recently created VYRON short links"),

  new SlashCommandBuilder()
    .setName("qr")
    .setDescription("Generate a QR code")
    .addStringOption(option =>
      option
        .setName("content")
        .setDescription("URL or text to put in the QR code")
        .setRequired(true)
        .setMaxLength(1500)
    ),

  new SlashCommandBuilder()
    .setName("poll")
    .setDescription("Create a yes/no poll")
    .addStringOption(option =>
      option
        .setName("question")
        .setDescription("Your poll question")
        .setRequired(true)
        .setMaxLength(250)
    ),

  new SlashCommandBuilder()
    .setName("suggest")
    .setDescription("Submit a suggestion")
    .addStringOption(option =>
      option
        .setName("idea")
        .setDescription("Your suggestion")
        .setRequired(true)
        .setMaxLength(1000)
    ),

  new SlashCommandBuilder()
    .setName("report")
    .setDescription("Submit a server report")
    .addStringOption(option =>
      option
        .setName("details")
        .setDescription("Describe the issue")
        .setRequired(true)
        .setMaxLength(1000)
    ),

  new SlashCommandBuilder()
    .setName("maintenance")
    .setDescription("Enable or disable maintenance mode")
    .addBooleanOption(option =>
      option
        .setName("enabled")
        .setDescription("Turn maintenance mode on or off")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("clear")
    .setDescription("Delete recent messages from this channel")
    .addIntegerOption(option =>
      option
        .setName("amount")
        .setDescription("Number of messages to delete (1–50)")
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(50)
    ),

  new SlashCommandBuilder()
    .setName("config")
    .setDescription("Show VYRON configuration status"),

  new SlashCommandBuilder()
    .setName("announce")
    .setDescription("Publish an announcement")
    .addChannelOption(option =>
      option
        .setName("channel")
        .setDescription("Where to publish the announcement")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addStringOption(option =>
      option
        .setName("message")
        .setDescription("Announcement text")
        .setRequired(true)
        .setMaxLength(1900)
    )
].map(command => command.toJSON());

// --------------------------------------------------
// REGISTER COMMANDS
// --------------------------------------------------

async function registerCommands(client) {
  const rest = new REST({ version: "10" })
    .setToken(process.env.DISCORD_BOT_TOKEN);

  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );

    console.log("VYRON slash commands registered.");
  } catch (error) {
    console.error("Command registration failed:", error.message);
  }
}

// --------------------------------------------------
// DISCORD BOT
// --------------------------------------------------

if (process.env.DISCORD_BOT_TOKEN) {
  discordClient = new Client({
    intents: [GatewayIntentBits.Guilds]
  });

  discordClient.once("ready", async () => {
    discordReady = true;

    console.log(`Discord bot connected as ${discordClient.user.tag}`);

    await registerCommands(discordClient);
  });

  discordClient.on("interactionCreate", async interaction => {
    if (!interaction.isChatInputCommand()) return;

    try {
      const command = interaction.commandName;

      // HELP
      if (command === "help") {
        const embed = makeEmbed(
          "VYRON Command Guide",
          "Your Discord control center. Here are the currently available commands."
        )
          .addFields(
            {
              name: "GENERAL",
              value:
                "`/help` — Display this guide\n" +
                "`/ping` — Check bot latency\n" +
                "`/info` — Detailed server information\n" +
                "`/botstatus` — Bot status and uptime"
            },
            {
              name: "TOOLS",
              value:
                "`/links` — View recent short links\n" +
                "`/qr` — Generate a QR code"
            },
            {
              name: "COMMUNITY",
              value:
                "`/poll` — Create a yes/no poll\n" +
                "`/suggest` — Submit an idea\n" +
                "`/report` — Report an issue"
            },
            {
              name: "ADMINISTRATION",
              value:
                "`/maintenance` — Toggle maintenance mode\n" +
                "`/clear` — Delete recent messages\n" +
                "`/config` — View configuration status\n" +
                "`/announce` — Publish an announcement"
            }
          )
          .setThumbnail(
            discordClient.user.displayAvatarURL()
          );

        return interaction.reply({
          embeds: [embed],
          ephemeral: true
        });
      }

      // PING
      if (command === "ping") {
        return interaction.reply({
          content:
            `Pong! VYRON is online.\n` +
            `WebSocket latency: ${discordClient.ws.ping}ms`,
          ephemeral: true
        });
      }

      // SERVER INFO
      if (command === "info") {
        if (!interaction.guild) {
          return interaction.reply({
            content: "Use this command inside a server.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        const guild = interaction.guild;
        let owner = "Unavailable";

        try {
          const ownerMember = await guild.fetchOwner();
          owner = `${ownerMember.user.tag} (${ownerMember.id})`;
        } catch {}

        const channels = guild.channels.cache;
        const textChannels = channels.filter(
          channel => channel.type === ChannelType.GuildText
        ).size;

        const voiceChannels = channels.filter(
          channel => channel.type === ChannelType.GuildVoice
        ).size;

        const categories = channels.filter(
          channel => channel.type === ChannelType.GuildCategory
        ).size;

        const embed = new EmbedBuilder()
          .setColor(0x7665ff)
          .setTitle(`Server Information — ${guild.name}`)
          .setDescription(
            guild.description || "No server description has been set."
          )
          .addFields(
            {
              name: "OWNER",
              value: owner,
              inline: false
            },
            {
              name: "MEMBERS",
              value: `${guild.memberCount}`,
              inline: true
            },
            {
              name: "BOOSTS",
              value: `${guild.premiumSubscriptionCount || 0}`,
              inline: true
            },
            {
              name: "BOOST LEVEL",
              value: `${guild.premiumTier}`,
              inline: true
            },
            {
              name: "TEXT CHANNELS",
              value: `${textChannels}`,
              inline: true
            },
            {
              name: "VOICE CHANNELS",
              value: `${voiceChannels}`,
              inline: true
            },
            {
              name: "CATEGORIES",
              value: `${categories}`,
              inline: true
            },
            {
              name: "ROLES",
              value: `${guild.roles.cache.size}`,
              inline: true
            },
            {
              name: "EMOJIS",
              value: `${guild.emojis.cache.size}`,
              inline: true
            },
            {
              name: "VERIFICATION LEVEL",
              value: `${guild.verificationLevel}`,
              inline: true
            },
            {
              name: "SERVER CREATED",
              value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:F>`,
              inline: false
            },
            {
              name: "SERVER ID",
              value: guild.id,
              inline: false
            }
          )
          .setFooter({ text: "VYRON Server Information" })
          .setTimestamp();

        if (guild.iconURL()) {
          embed.setThumbnail(guild.iconURL({ size: 256 }));
        }

        return interaction.editReply({
          embeds: [embed]
        });
      }

      // BOT STATUS
      if (command === "botstatus") {
        const uptime = Math.floor(
          (Date.now() - startedAt) / 1000
        );

        const days = Math.floor(uptime / 86400);
        const hours = Math.floor((uptime % 86400) / 3600);
        const minutes = Math.floor((uptime % 3600) / 60);
        const seconds = uptime % 60;

        const embed = makeEmbed(
          "VYRON Bot Status",
          discordReady ? "🟢 Connected and operational" : "🔴 Disconnected"
        ).addFields(
          {
            name: "UPTIME",
            value: `${days}d ${hours}h ${minutes}m ${seconds}s`,
            inline: true
          },
          {
            name: "LATENCY",
            value: `${discordClient.ws.ping}ms`,
            inline: true
          },
          {
            name: "SERVERS",
            value: `${discordClient.guilds.cache.size}`,
            inline: true
          },
          {
            name: "VERSION",
            value: "0.3.0",
            inline: true
          },
          {
            name: "AI CONFIGURED",
            value: openai ? "Yes" : "No",
            inline: true
          }
        );

        return interaction.reply({
          embeds: [embed],
          ephemeral: true
        });
      }

      // SHORT LINKS
      if (command === "links") {
        if (!(await requireDiscordAdmin(interaction))) return;

        const links = readLinks().slice(0, 10);

        if (!links.length) {
          return interaction.reply({
            content: "No VYRON short links have been created yet.",
            ephemeral: true
          });
        }

        const baseUrl = process.env.APP_URL
          ? process.env.APP_URL.replace(/\/$/, "")
          : null;

        const description = links.map(link => {
          const shortUrl = baseUrl
            ? `${baseUrl}/${link.code}`
            : `/${link.code}`;

          return `**${link.code}** — ${shortUrl}\nClicks: ${link.clicks}`;
        }).join("\n\n");

        return interaction.reply({
          embeds: [
            makeEmbed("VYRON LinkShort", description)
          ],
          ephemeral: true
        });
      }

      // QR CODE
      if (command === "qr") {
        await interaction.deferReply({ ephemeral: true });

        const content = interaction.options.getString("content", true);

        const qrBuffer = await QRCode.toBuffer(content, {
          type: "png",
          width: 700,
          margin: 2,
          errorCorrectionLevel: "M"
        });

        const attachment = new AttachmentBuilder(qrBuffer, {
          name: "vyron-qr.png"
        });

        return interaction.editReply({
          content: "Here is your VYRON QR code.",
          files: [attachment]
        });
      }

      // POLL
      if (command === "poll") {
        const question = interaction.options.getString("question", true);

        const embed = makeEmbed(
          "📊 Community Poll",
          `**${question}**\n\n👍 Yes\n👎 No`
        ).addFields({
          name: "Created by",
          value: interaction.user.tag
        });

        await interaction.reply({
          embeds: [embed],
          allowedMentions: { parse: [] }
        });

        const message = await interaction.fetchReply();

        await message.react("👍");
        await message.react("👎");

        return;
      }

      // SUGGESTION
      if (command === "suggest") {
        const idea = interaction.options.getString("idea", true);

        const channelId =
          process.env.DISCORD_SUGGESTION_CHANNEL_ID ||
          process.env.DISCORD_DEFAULT_CHANNEL_ID;

        if (!channelId) {
          return interaction.reply({
            content: "Suggestion channel is not configured.",
            ephemeral: true
          });
        }

        const channel = await discordClient.channels.fetch(channelId);

        if (!channel || !channel.isTextBased() || !channel.send) {
          return interaction.reply({
            content: "The configured suggestion channel is unavailable.",
            ephemeral: true
          });
        }

        const embed = makeEmbed(
          "💡 New Suggestion",
          idea
        ).addFields({
          name: "Submitted by",
          value: `${interaction.user.tag} (${interaction.user.id})`
        });

        const message = await channel.send({
          embeds: [embed],
          allowedMentions: { parse: [] }
        });

        await message.react("👍");
        await message.react("👎");

        return interaction.reply({
          content: "Your suggestion has been submitted. Thank you!",
          ephemeral: true
        });
      }

      // REPORT
      if (command === "report") {
        const details = interaction.options.getString("details", true);

        const channelId =
          process.env.DISCORD_REPORT_CHANNEL_ID ||
          process.env.DISCORD_DEFAULT_CHANNEL_ID;

        if (!channelId) {
          return interaction.reply({
            content: "Report channel is not configured.",
            ephemeral: true
          });
        }

        const channel = await discordClient.channels.fetch(channelId);

        if (!channel || !channel.isTextBased() || !channel.send) {
          return interaction.reply({
            content: "The configured report channel is unavailable.",
            ephemeral: true
          });
        }

        const embed = makeEmbed(
          "🚩 New Report",
          details
        ).addFields({
          name: "Submitted by",
          value: `${interaction.user.tag} (${interaction.user.id})`
        });

        await channel.send({
          embeds: [embed],
          allowedMentions: { parse: [] }
        });

        return interaction.reply({
          content: "Your report has been submitted privately.",
          ephemeral: true
        });
      }

      // MAINTENANCE
      if (command === "maintenance") {
        if (!(await requireDiscordAdmin(interaction))) return;

        maintenanceMode = interaction.options.getBoolean("enabled", true);

        return interaction.reply({
          content: maintenanceMode
            ? "🟠 VYRON maintenance mode is now ENABLED."
            : "🟢 VYRON maintenance mode is now DISABLED.",
          ephemeral: true
        });
      }

      // CLEAR MESSAGES
      if (command === "clear") {
        if (!(await requireDiscordAdmin(interaction))) return;

        const amount = interaction.options.getInteger("amount", true);
        const channel = interaction.channel;

        if (!channel || !channel.isTextBased() || !channel.bulkDelete) {
          return interaction.reply({
            content: "This channel does not support bulk deletion.",
            ephemeral: true
          });
        }

        await interaction.deferReply({ ephemeral: true });

        const deleted = await channel.bulkDelete(amount, true);

        return interaction.editReply({
          content:
            `Deleted ${deleted.size} recent messages.\n` +
            "Discord does not allow bulk deletion of messages older than 14 days."
        });
      }

      // CONFIGURATION
      if (command === "config") {
        if (!(await requireDiscordAdmin(interaction))) return;

        const embed = makeEmbed(
          "VYRON Configuration",
          "Configuration overview. Secret values are never displayed."
        ).addFields(
          {
            name: "DISCORD BOT",
            value: discordReady ? "Connected" : "Disconnected",
            inline: true
          },
          {
            name: "AI API",
            value: openai ? "Configured" : "Not configured",
            inline: true
          },
          {
            name: "ADMIN ALLOWLIST",
            value: getAdminIds().length ? "Configured" : "Not configured",
            inline: true
          },
          {
            name: "DEFAULT CHANNEL",
            value: process.env.DISCORD_DEFAULT_CHANNEL_ID ? "Configured" : "Not configured",
            inline: true
          },
          {
            name: "SUGGESTION CHANNEL",
            value: process.env.DISCORD_SUGGESTION_CHANNEL_ID ? "Configured" : "Using default / not configured",
            inline: true
          },
          {
            name: "REPORT CHANNEL",
            value: process.env.DISCORD_REPORT_CHANNEL_ID ? "Configured" : "Using default / not configured",
            inline: true
          },
          {
            name: "MAINTENANCE",
            value: maintenanceMode ? "Enabled" : "Disabled",
            inline: true
                        }
        );

        return interaction.reply({
          embeds: [embed],
          ephemeral: true
        });
      }

      // ANNOUNCEMENT
      if (command === "announce") {
        if (!(await requireDiscordAdmin(interaction))) return;

        const channel = interaction.options.getChannel("channel", true);
        const messageText = interaction.options.getString("message", true);

        if (!channel.isTextBased() || !channel.send) {
          return interaction.reply({
            content: "That channel cannot receive messages.",
            ephemeral: true
          });
        }

        await channel.send({
          embeds: [
            makeEmbed("📢 Announcement", messageText)
              .addFields({
                name: "Published by",
                value: interaction.user.tag
              })
          ],
          allowedMentions: { parse: [] }
        });

        return interaction.reply({
          content: `Announcement published in ${channel}.`,
          ephemeral: true
        });
      }

    } catch (error) {
      console.error("Slash command error:", error);

      const response = {
        content: "Something went wrong. Check the Render logs and bot permissions.",
        ephemeral: true
      };

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(response).catch(() => {});
      } else {
        await interaction.reply(response).catch(() => {});
      }
    }
  });

  discordClient.on("error", error => {
    console.error("Discord client error:", error.message);
  });

  discordClient.login(process.env.DISCORD_BOT_TOKEN).catch(error => {
    console.error("Discord login failed:", error.message);
  });
}

// WEB APP API

app.get("/api/status", (_req, res) => {
  res.json({
    app: "VYRON",
    version: "0.3.0",
    aiConfigured: Boolean(openai),
    discordConfigured: Boolean(discordClient),
    discordReady,
    maintenanceMode
  });
});

app.post("/api/chat", requireAdmin, async (req, res) => {
  try {
    if (!openai) {
      return res.status(503).json({
        error: "AI is not configured. Add OPENAI_API_KEY on the server."
      });
    }

    const message = String(req.body.message || "").trim();

    if (!message || message.length > 6000) {
      return res.status(400).json({
        error: "Enter a message (max 6,000 characters)."
      });
    }

    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: "You are VYRON's helpful AI assistant. Be clear, accurate, and concise."
        },
        { role: "user", content: message }
      ]
    });

    res.json({
      reply: completion.choices[0]?.message?.content || "No response received."
    });
  } catch (error) {
    console.error("AI request failed:", error.message);
    res.status(500).json({
      error: "The AI request failed. Check the server logs and API configuration."
    });
  }
});

app.get("/api/links", requireAdmin, (_req, res) => {
  res.json(readLinks().map(({ code, url, clicks, createdAt }) => ({
    code, url, clicks, createdAt
  })));
});

app.post("/api/links", requireAdmin, (req, res) => {
  const url = String(req.body.url || "").trim();
  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    return res.status(400).json({ error: "Enter a valid URL." });
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return res.status(400).json({
      error: "Only http and https links are supported."
    });
  }

  const requested = String(req.body.alias || "").trim().toLowerCase();
  const code = requested || crypto.randomBytes(4).toString("hex");

  if (!/^[a-z0-9_-]{3,30}$/.test(code)) {
    return res.status(400).json({
      error: "Alias must be 3–30 characters."
    });
  }

  const links = readLinks();

  if (links.some(link => link.code === code)) {
    return res.status(409).json({
      error: "That alias is already in use."
    });
  }

  const item = {
    code,
    url: parsed.toString(),
    clicks: 0,
    createdAt: new Date().toISOString()
  };

  links.unshift(item);
  writeLinks(links);

  res.status(201).json({
    ...item,
    shortUrl: `${req.protocol}://${req.get("host")}/${code}`
  });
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
    if (!discordClient || !discordReady) {
      return res.status(503).json({
        error: "Discord bot is not connected."
      });
    }

    const channelId = String(
      req.body.channelId ||
      process.env.DISCORD_DEFAULT_CHANNEL_ID ||
      ""
    ).trim();

    const message = String(req.body.message || "").trim();

    if (!channelId || !message || message.length > 1900) {
      return res.status(400).json({
        error: "Provide a channel ID and a message of up to 1,900 characters."
      });
    }

    const channel = await discordClient.channels.fetch(channelId);

    if (!channel || !channel.isTextBased() || typeof channel.send !== "function") {
      return res.status(400).json({
        error: "That channel cannot receive messages."
      });
    }

    await channel.send({
      content: message,
      allowedMentions: { parse: [] }
    });

    res.json({ sent: true });
  } catch (error) {
    console.error("Discord send failed:", error.message);
    res.status(500).json({
      error: "Could not send the Discord message."
    });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`VYRON v0.3.0 is running on port ${PORT}`);
});
