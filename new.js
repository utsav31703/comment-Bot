require("dotenv").config();
const { TelegramClient } = require("telegram");
const { StringSession } = require("telegram/sessions");
const { NewMessage } = require("telegram/events");
const { Telegraf } = require("telegraf");
const input = require("input");
const fs = require("fs");
const { exec } = require("child_process");

// ========= CONFIG CHECK ==========
if (!process.env.API_ID || !process.env.API_HASH || !process.env.CONTROL_BOT_TOKEN || !process.env.ADMIN_ID) {
  console.log("❌ Missing required environment variables in .env file.");
  process.exit(1);
}

const apiId = Number(process.env.API_ID);
const apiHash = process.env.API_HASH;

const CHANNEL_ID = process.env.CHANNEL_ID;
const DISCUSSION_GROUP_ID = process.env.DISCUSSION_GROUP_ID;
const ADMIN_ID = Number(process.env.ADMIN_ID);
const CONTROL_BOT_TOKEN = process.env.CONTROL_BOT_TOKEN;
const SESSION_FILE = process.env.SESSION_FILE || "session.txt";

let isActive = true;

// ========= LOGGING ==========
if (!fs.existsSync("logs")) fs.mkdirSync("logs");

function logToFile(text) {
  const logPath = "logs/comment.log";
  const message = `${new Date().toISOString()} - ${text}\n`;

  try {
    fs.appendFileSync(logPath, message);
  } catch { }
}

// ========= SESSION HANDLING ==========
let stringSession = fs.existsSync(SESSION_FILE)
  ? fs.readFileSync(SESSION_FILE, "utf-8").trim()
  : "";

const client = new TelegramClient(
  new StringSession(stringSession),
  apiId,
  apiHash,
  { connectionRetries: 5 }
);

// =============== MAIN AUTO COMMENT BOT ====================
async function start() {
  console.log("🚀 Starting Auto Comment Bot...");

  try {
    await client.start({
      phoneNumber: async () => await input.text("📱 Enter phone number: "),
      password: async () => await input.text("🔐 Enter 2FA Password (if enabled): "),
      phoneCode: async () => await input.text("📩 Enter login code: "),
      onError: err => console.log("❌ Login Error:", err)
    });

    console.log("✅ Logged into Telegram successfully!");
    fs.writeFileSync(SESSION_FILE, client.session.save());
    console.log("💾 Session Saved!");

  } catch (err) {
    console.log("❌ Failed to login:", err.message);
    process.exit(1);
  }

  client.addEventHandler(async (event) => {
    if (!isActive) return;

    try {
      const message = event.message;
      if (!message?.peerId?.channelId) return;

      if (message.peerId.channelId.toString() !== DISCUSSION_GROUP_ID) return;
      if (!message.fwdFrom?.fromId?.channelId) return;

      const senderChannel = message.fwdFrom.fromId.channelId.toString();
      if (senderChannel !== CHANNEL_ID) return;

      const text = message.message || "";
      const lines = text.trim().split("\n").length;

      if (lines >= 3) {
        await client.sendMessage(event.chatId, {
          message: process.env.REPLY_TEXT || "j",
          replyTo: message.id,
        });

        console.log(`💬 Replied to message: ${message.id}`);
        logToFile(`Commented on message: ${message.id}`);
      }

    } catch (err) {
      console.log("⚠ Error handling message:", err.message);
      logToFile(`ERROR: ${err.message}`);
    }
  }, new NewMessage({}));

  console.log("📡 Auto Comment Bot Running...");
}

// ================= CONTROL BOT =====================
const controlBot = new Telegraf(CONTROL_BOT_TOKEN);

function onlyAdmin(ctx, next) {
  if (ctx.from?.id !== ADMIN_ID) return ctx.reply("🚫 Unauthorized");
  return next();
}

controlBot.start(onlyAdmin, (ctx) => {
  ctx.reply(`🤖 Auto Comment Bot Status:
  
Status: ${isActive ? "🟢 Active" : "🔴 Paused"}
Channel: ${CHANNEL_ID}
Discussion Group: ${DISCUSSION_GROUP_ID}

Use /help for commands.`);
});

controlBot.command("help", onlyAdmin, (ctx) =>
  ctx.reply(`🔧 Commands:

/startcomment – Enable auto-comment
/stopcomment – Disable auto-comment
/status – Check status
/ping – Test bot connectivity
/restart – Restart comment bot
/logfile – Show recent logs`)
);

controlBot.command("ping", onlyAdmin, (ctx) => ctx.reply("🏓 Pong!"));

controlBot.command("status", onlyAdmin, (ctx) => {
  ctx.reply(`📊 Status Report:

Mode: ${isActive ? "🟢 Running" : "🔴 Paused"}
CHANNEL: ${CHANNEL_ID}
GROUP: ${DISCUSSION_GROUP_ID}`);
});

controlBot.command("startcomment", onlyAdmin, (ctx) => {
  isActive = true;
  logToFile("AUTO COMMENT ENABLED");
  ctx.reply("🟢 Auto-comment ENABLED");
});

controlBot.command("stopcomment", onlyAdmin, (ctx) => {
  isActive = false;
  logToFile("AUTO COMMENT PAUSED");
  ctx.reply("🔴 Auto-comment PAUSED");
});

controlBot.command("logfile", onlyAdmin, (ctx) => {
  try {
    const logs = fs.readFileSync("logs/comment.log", "utf8");
    ctx.reply(`📝 Logs:\n\n${logs.slice(-4000)}`);
  } catch {
    ctx.reply("⚠ No logs found.");
  }
});

controlBot.command("restart", onlyAdmin, (ctx) => {
  exec("pm2 restart auto-comment", () => {});
  ctx.reply("♻ Restarting bot...");
});

// ========= START BOTH SYSTEMS ==========
start();
controlBot.launch().then(() => {
  logToFile("CONTROL BOT STARTED");
  console.log("🤖 Control Bot Online");
});

// ========= SAFE SHUTDOWN ==========
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    console.log("\n🛑 Shutting down...");
    logToFile("SYSTEM SHUTDOWN");

    try {
      await client.disconnect();
      await controlBot.stop();
    } catch {}

    process.exit(0);
  });
}
