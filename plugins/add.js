'use strict';

const checkAdmin = require('../library/isAdmin');

module.exports = {
  command: ['add'],
  category: 'group',
  desc: 'Add a member to group',
  usage: '.add 919876543210',
  group: true,

  async execute(sock, m, context) {
    const { reply, args, isOwner, isAdmin } = context;

    // live check: ctx.isBotAdmin compares phone numbers and is wrong in LID groups
    const { isBotAdmin } = await checkAdmin(sock, m.chat, m.sender);
    if (!isBotAdmin) return reply('_Make me admin first_');
    if (!isOwner && !isAdmin) return reply('_Admin or owner only_');

    let input = args.join(' ');
    
    // Get from reply or args
    if (!input && m.quoted?.sender) {
      input = m.quoted.sender.split('@')[0];
    }
    
    if (!input) return reply('_Usage: .add 919876543210_');

    // Clean the number
    let number = input
      .replace(/\+/g, '')
      .replace(/\s/g, '')
      .replace(/\(/g, '')
      .replace(/\)/g, '')
      .replace(/-/g, '');
    
    // Add @s.whatsapp.net if not present
    if (!number.includes('@')) {
      number = number + '@s.whatsapp.net';
    }
    
    try {
      // groupParticipantsUpdate does not throw on a refused add, it returns a status per number
      const status = String((await sock.groupParticipantsUpdate(m.chat, [number], 'add'))?.[0]?.status || '200');
      if (status === '403') return reply('_Cannot add number. User may have privacy settings enabled._');
      if (status !== '200') return reply(`_Failed to add (status ${status})_`);
      const num = number.split('@')[0];
      await reply(`_Added @${num}_`);
    } catch (error) {
      console.error('Add error:', error);
      
      if (error.message.includes('405')) {
        reply('_Cannot add number. User may have privacy settings enabled._');
      } else if (error.message.includes('403')) {
        reply('_Bot is not admin or user cannot be added_');
      } else {
        reply(`_Failed: ${error.message}_`);
      }
    }
  }
};