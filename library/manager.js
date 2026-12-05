const {
  jidNormalizedUser,
  getContentType,
  downloadContentFromMessage
} = require('@itsliaaa/baileys');

const SYSTEM_TYPES = new Set([
  'protocolMessage',
  'senderKeyDistributionMessage',
  'reactionMessage',
  'pollUpdateMessage',
  'groupV2Change',
  'groupNotification',
  'liveLocationMessage',
  'stickerSyncRmrMessage',
  'keepInChatMessage',
  'callLogMesssage',
]);

const smsg = (sock, m) => {
  if (!m) return m;

  m.id      = m.key.id;
  m.chat    = m.key.remoteJid;
  m.fromMe  = m.key.fromMe;
  m.isGroup = m.chat.endsWith('@g.us');
  m.sender  = jidNormalizedUser(m.fromMe ? sock.user.id : (m.key.participant || m.chat));
  m.pushName = m.pushName || 'User';

  if (!m.message) return m;

  m.mtype = getContentType(m.message);
  m.msg   = m.message[m.mtype];

  if (SYSTEM_TYPES.has(m.mtype)) {
    m.isSystem = true;
    m.body = '';
    m.text = '';
    return m;
  }

  // Unwrap view-once
  if (m.mtype === 'viewOnceMessage' || m.mtype === 'viewOnceMessageV2') {
    m.msg   = m.msg.message;
    m.mtype = getContentType(m.msg);
    m.msg   = m.msg[m.mtype];
  }

  // ── FIX: Safe body extraction — always a string, never null/undefined ──
  m.body = (
    m.message?.conversation?.trim() ||
    m.message?.extendedTextMessage?.text?.trim() ||
    m.message?.imageMessage?.caption?.trim() ||
    m.message?.videoMessage?.caption?.trim() ||
    m.message?.documentMessage?.caption?.trim() ||
    m.message?.buttonsResponseMessage?.selectedButtonId?.trim() ||
    m.msg?.text?.trim() ||
    m.msg?.caption?.trim() ||
    ''
  );
  m.text = m.body;

  // ── Quoted message ──
  const ctx = m.msg?.contextInfo;
  if (ctx?.quotedMessage) {
    const qMsg  = ctx.quotedMessage;
    const qType = getContentType(qMsg);

    const qSender = ctx.participant ? jidNormalizedUser(ctx.participant) : (m.isGroup ? '' : m.chat);
    const qBody = (
      qMsg.conversation ||
      qMsg.extendedTextMessage?.text ||
      qMsg[qType]?.caption ||
      qMsg[qType]?.text ||
      ''
    ).trim();
    const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map(jidNormalizedUser);
    const qFromMe = me.includes(qSender);

    m.quoted = {
      mtype:   qType,
      msg:     qMsg[qType],
      message: qMsg,
      sender:  qSender,
      id:      ctx.stanzaId,
      fromMe:  qFromMe,
      // key of the quoted message, in the shape sendMessage({ delete }) / ({ forward }) expect
      key: {
        remoteJid: m.chat,
        id:        ctx.stanzaId,
        fromMe:    qFromMe,
        ...(m.isGroup && qSender && !qFromMe ? { participant: qSender } : {})
      },
      body: qBody,
      text: qBody,

      download: async () => {
        try {
          const msg    = qMsg[qType];
          const stream = await downloadContentFromMessage(msg, qType.replace('Message', ''));
          let buffer   = Buffer.from([]);
          for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
          return buffer;
        } catch { return null; }
      }
    };
  }

  m.mentionedJid = ctx?.mentionedJid || [];

  // ── Download method for media messages ──
  if (m.msg?.url || m.msg?.directPath) {
    m.download = async () => {
      try {
        const stream = await downloadContentFromMessage(m.msg, m.mtype.replace('Message', ''));
        let buffer   = Buffer.from([]);
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
        return buffer;
      } catch { return null; }
    };
  }

  // ── NULL-SAFE REPLY ──
  m.reply = (text) => {
    if (text === null || text === undefined) return Promise.resolve();
    if (typeof text !== 'string') return Promise.resolve();
    if (text.trim() === '') return Promise.resolve();
    if (text === '_') return Promise.resolve();
    const clean = text.replace(/[_*~`]/g, '').trim();
    if (clean === '') return Promise.resolve();
    try {
      return sock.sendMessage(m.chat, { text: text.trim() }, { quoted: m });
    } catch { return Promise.resolve(); }
  };

  return m;
};

module.exports = { smsg };
