<p align="center">
  <img src="assets/banner.png" alt="Zev Bot: a WhatsApp bot you run yourself" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-20%2B-ffcc1f?style=for-the-badge&labelColor=120607" alt="Node 20+">
  <img src="https://img.shields.io/badge/whatsapp-multi--device-ffcc1f?style=for-the-badge&labelColor=120607" alt="WhatsApp multi-device">
  <img src="https://img.shields.io/badge/plugins-gist%20install-ffcc1f?style=for-the-badge&labelColor=120607" alt="Plugins from a gist">
  <img src="https://img.shields.io/badge/license-MIT-ffcc1f?style=for-the-badge&labelColor=120607" alt="MIT license">
</p>

**Zev Bot** is a WhatsApp bot framework for developers and power users, built on Baileys.
Link your number, deploy it where you like, add plugins.

---

<a id="get-started"></a>
<img src="assets/readme/h-start.png" alt="1. Get started" width="100%">

### 1. Get your session ID

Open the Zev Bot session site, type your WhatsApp number (or scan the QR), and enter the 8-letter code in
**WhatsApp → Linked devices → Link a device → Link with phone number**.
Your session ID lands in your own chat ("Message yourself"). It starts with `zev~`.

> Keep it private. Anyone with your session ID can run a bot on your account.

### 2. Fork this repo

<a href="https://github.com/c7xto/zev-whatsapp-bot/fork"><img src="https://img.shields.io/badge/fork%20this%20repo-120607?style=for-the-badge&logo=github&logoColor=ffcc1f" alt="Fork this repo"></a>

### 3. Deploy

Set at least `SESSION_ID` and `OWNER` (see [Settings](#settings)), then pick a host.

<details>
<summary><b>Render</b></summary>

1. render.com → **New → Web Service** → connect your fork.
2. Runtime **Node**, build `npm install`, start `npm start`.
3. Environment tab: add `SESSION_ID=zev~your_paste_id` and `OWNER=your_number`.
4. Deploy.

</details>

<details>
<summary><b>Koyeb</b></summary>

1. koyeb.com → **Create App** → connect your fork.
2. Node.js 20, build `npm install`, start `npm start`.
3. Add `SESSION_ID` and `OWNER` as environment variables, then deploy.

</details>

<details>
<summary><b>VPS / RDP</b></summary>

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt install nodejs -y
git clone https://github.com/c7xto/zev-whatsapp-bot && cd zev-whatsapp-bot && npm install
printf 'SESSION_ID=zev~your_paste_id\nOWNER=your_number\nPREFIX=.\nMODE=public\n' > .env
npm i -g pm2 && pm2 start ecosystem.config.js && pm2 save && pm2 startup
```

</details>

<details>
<summary><b>Pterodactyl / private panel</b></summary>

1. Create a server with the **Node.js** egg (Node 20 or newer).
2. In the console: `git clone https://github.com/c7xto/zev-whatsapp-bot .` then `npm install`.
3. Startup tab: start command `node index.js`, add `SESSION_ID` and `OWNER`.
4. Press **Start**.

</details>

---

<a id="what-it-does"></a>
<img src="assets/readme/h-features.png" alt="2. What it does" width="100%">

| | |
|---|---|
| **📥 Downloads** | Paste an Instagram, YouTube, TikTok, Facebook, X or Pinterest link and the bot sends the media back. Or `.dl <link>`, `.song`, `.ytv`, `.sp`. |
| **🎨 Stickers & convert** | `.sticker`, `.take`, `.attp`, `.brat`, sticker to `.photo` / `.video`, `.mp3`, `.pdf`. |
| **👥 Groups** | `.antilink`, `.antispam`, `.warn` (3 warnings = removed), `.kick`, `.promote`, `.tagall`, `.welcome`, `.mute`. |
| **🛠️ Tools** | `.tr` (reply to translate to English), `.remind 30m call mom`, `.carrier` (number details), `.tts`, `.identify` (find a song), `.url`, `.whois`. |
| **👑 Owner** | Sudo users (`.setsudo`), `.mode`, `.setvar`, `.install <gist>` for plugins, `.reload`, auto temp-file cleanup. |

Send `.menu` for the full list, or `.help <command>` to see how one works.

---

<a id="settings"></a>
<img src="assets/readme/h-settings.png" alt="3. Settings" width="100%">

Put these in `.env` (or your host's environment variables).

| Name | Needed | What it does |
|---|---|---|
| `SESSION_ID` | yes | Your session ID, `zev~...` |
| `OWNER` | yes | Your number with country code, no `+` (several: comma-separated) |
| `PREFIX` | no | Command prefix, default `.` |
| `MODE` | no | `public` (default), `private`, `group` or `pm` |
| `SUDO` | no | Extra numbers allowed to use owner commands |
| `ALIVE` | no | Your `.alive` message, optionally `text;image_url` |
| `PACK_NAME`, `PACK_AUTHOR` | no | Sticker pack name and author |

---

<a id="plugins"></a>
<img src="assets/readme/h-plugins.png" alt="4. Plugins" width="100%">

Install a plugin from a GitHub gist:

```
.install https://gist.github.com/you/abc123
.plugins          list installed plugins
.remove <name>    uninstall
```

Each plugin is one file in `plugins/` that exports `command`, `desc` and `execute(sock, m, ctx)`. Copy any built-in plugin as a starting point.

---

<p align="center">
  <sub>Zev Bot · based on X-MEGATRON by <a href="https://github.com/COD-LUCAS">COD-LUCAS</a> · MIT license</sub>
</p>
