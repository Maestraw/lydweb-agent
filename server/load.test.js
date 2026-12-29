// Many chats at the same moment, some messages arriving twice, and servers racing for the same chat.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { business, stop, tel, fs } from './testkit.js';
import { receive, chatRef } from './queue.js';
import { answer, sweep } from './answer.js';
import { pretend } from './pretend.js';
after(stop);
const CHATS = Number(process.env.CHATS) || 150, SHOPS = 10;

/** As the connector does it: until it is saved. */
const save = async (shop, m) => { for (let i = 0; ; i++) try { return await receive(fs, shop, m); } catch (e) { if (i > 6) throw e; await new Promise((r) => setTimeout(r, 200 * 2 ** i)); } };

test(`${CHATS} people write to ${SHOPS} businesses at once`, async (t) => {
  const model = pretend({ wait: [300, 900], fails: 0.05 }), deps = { fs, model }, shops = await Promise.all(Array.from({ length: SHOPS }, (_, i) => business(i % 2 ? 'gym' : 'laundry')));
  await Promise.all(shops.map((s) => s.call('PUT', '/shop', { on: true })));
  const quiet = console.error; console.error = () => {}; // the model fails now and then, on purpose
  const began = Date.now(), waits = [];
  await Promise.all(Array.from({ length: CHATS }, async (_, i) => {
    const shop = shops[i % SHOPS].id, phone = tel(), chat = phone.slice(1), start = Date.now(), going = [];
    for (let k = 0; k < 3; k++) {
      const m = { chat, id: `w${i}-${k}`, text: `part${k} of ${i}.`, phone, jid: `${chat}@s.whatsapp.net` };
      const twice = i % 5 === 0; // WhatsApp and Google both give some things twice
      if (twice) { const [a, b] = await Promise.all([save(shop, m), save(shop, m)]); assert.equal(a !== b, true, 'saved once'); } else await save(shop, m);
      going.push(answer(deps, shop, chat)); if (twice) going.push(answer(deps, shop, chat));
      await new Promise((r) => setTimeout(r, 30));
    }
    await Promise.all(going); waits.push(Date.now() - start);
    shops[i % SHOPS].chats = [...(shops[i % SHOPS].chats ?? []), [chat, i]];
  }));
  const took = Date.now() - began;
  for (let i = 0; i < 6; i++) await sweep(deps, { olderThan: 0 });
  console.error = quiet;
  let replies = 0;
  await Promise.all(shops.flatMap((s) => s.chats.map(async ([chat, i]) => {
    const c = (await chatRef(fs, s.id, chat).get()).data(), log = (await chatRef(fs, s.id, chat).collection('messages').orderBy('at').get()).docs.map((d) => d.data());
    const agent = log.filter((m) => m.who === 'agent'); replies += agent.length;
    assert.equal(c.handled, 3, `chat ${i}`); assert.equal(c.lease, null); assert.equal(log.filter((m) => m.who === 'customer').length, 3); assert.equal(log.at(-1).who, 'agent');
    for (let k = 0; k < 3; k++) assert.equal(agent.filter((m) => m.text.includes(`part${k} of ${i}.`)).length, 1, `chat ${i}, message ${k}: answered once`);
    for (const m of agent) assert.ok([...m.text.matchAll(/of (\d+)\./g)].every((x) => Number(x[1]) === i), 'no mixing of chats');
  })));
  assert.equal((await fs.collection('agentWaiting').where('shop', 'in', shops.map((s) => s.id)).get()).size, 0);
  waits.sort((a, b) => a - b);
  t.diagnostic(`${CHATS * 3} messages, ${replies} answers in ${took} ms; half within ${waits[CHATS >> 1]} ms, 95% within ${waits[Math.floor(CHATS * 0.95)]} ms; up to ${model.most} answers in the making at once`);
});
