import path from 'node:path';
import { DATA } from '../config.js';
import { store } from './store.js';

const f = (n) => path.join(DATA, n);

export const db = {
  users: store(f('users.json'), { list: {} }),
  bots: store(f('bots.json'), { list: {} }),
  eco: store(f('eco.json'), { users: {} }),
  gacha: store(f('gacha.json'), { users: {}, claimed: {} }),
  chats: store(f('chats.json'), { groups: {} }),
  meta: store(f('meta.json'), { registration: true, channelJid: '', secret: '' }),
  stats: store(f('stats.json'), { cmd: {}, user: {}, err: {} }),
  profiles: store(f('profiles.json'), { list: {} }),
};
