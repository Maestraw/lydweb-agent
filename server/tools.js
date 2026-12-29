// What the agent may do by itself. Each one only ever touches the person who is writing: the model cannot name another
// customer or number, so nobody can talk it into showing somebody else's records.
import { stageOf } from './types.js';
import { niceDay, usd, isDay, today, text, cents } from './util.js';

const str = (description) => ({ type: 'STRING', description });
const NO_NUMBER = 'Their phone number is hidden by WhatsApp, so their records cannot be found. Ask a person of the team with ask_team.';

/** x: { book, shop, chat, person: { phone, name }, id: a name that is the same when this message is tried again, set(fields on the chat) } */
export const TOOLS = {
  ask_team: {
    description: 'Hands this chat to a person of the business. Use it for complaints, lost or damaged things, refunds, discounts, anything you do not know, anything about money already paid, or when they ask for a person.',
    parameters: { reason: str('In a few words, what the customer needs') }, required: ['reason'],
    run: async (x, a) => { x.set({ needs: text(a.reason, 200) || 'Asked for a person', needsAt: Date.now(), pausedUntil: Date.now() + x.pauseMs }); const who = x.shop.alertName || 'somebody from the team', call = x.shop.alertShare && x.shop.alert; return `Handed over. Tell them ${who} will reply here.${call ? ` If it is urgent they can call ${who} on ${x.shop.alert}: give them that number.` : ''} Do not promise a time.`; },
  },
  not_for_us: {
    description: 'Use when this is clearly a private chat with the owner (family, friends), an advert, or an automatic message from another company. Nothing is sent.',
    parameters: { reason: str('Why') }, required: ['reason'], silent: true,
    run: async (x, a) => { x.set({ personal: true, why: text(a.reason, 200) }); return 'Noted. Nothing will be sent.'; },
  },
  stop_messages: {
    description: 'Use when they ask for no more messages.', parameters: {}, required: [],
    run: async (x) => { x.set({ stopped: true }); return 'Noted. Confirm it in one short sentence.'; },
  },
  save_name: {
    description: 'Saves the name they gave you.', parameters: { name: str('Their name') }, required: ['name'],
    run: async (x, a) => { x.set({ name: text(a.name, 80) }); x.person.name = text(a.name, 80); return 'Saved.'; },
  },
  work_out_price: {
    description: 'Works out a total from the price list. Always use this instead of adding up yourself.',
    parameters: { lines: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: str('Exactly as on the price list'), quantity: { type: 'NUMBER' } }, required: ['name', 'quantity'] } } }, required: ['lines'],
    run: async (x, a) => {
      let sum = 0; const said = [];
      for (const l of (a.lines ?? []).slice(0, 30)) {
        const i = (x.shop.items ?? []).find((y) => y.name.toLowerCase() === String(l.name ?? '').trim().toLowerCase()), n = Number(l.quantity);
        if (!i) return `"${text(l.name)}" is not on the price list. Do not give a price for it: use ask_team.`;
        if (i.price == null) return `${i.name} has no price on the list. Do not give a price for it: use ask_team.`;
        if (!(n > 0)) return 'Ask how many first.';
        const c = Math.round(i.price * n); sum += c; said.push(`${i.name}: ${n} ${i.unit} = ${usd(c)}`);
      }
      return `${said.join('\n')}\nTotal: ${usd(sum)}`;
    },
  },
  my_jobs: {
    description: 'Looks up what the business is doing for this customer now, with each step: orders or bookings.', parameters: {}, required: [],
    run: async (x) => {
      if (!x.person.phone) return NO_NUMBER;
      const c = await x.book.findCustomer(x.person.phone), all = c ? await x.book.jobsOf(c.id) : [], list = all.filter((j) => j.open).concat(all.filter((j) => !j.open).slice(0, 2)).slice(0, 8);
      if (!list.length) return `Nothing is recorded for this number. They may have given another number: use ask_team if they are sure.`;
      return list.map((j) => [`${x.book.type.jobs.label[0]} ${j.no}: ${stageOf(x.shop.type, j.stage).label}`, j.what || j.lines.map((l) => `${l.qty} ${l.name}`).join(', '), j.day && `${x.book.type.jobs.when}: ${niceDay(j.day)}${j.time ? ` ${j.time}` : ''}`, j.total > 0 && (j.total > j.paid ? `Still to pay: ${usd(j.total - j.paid)}` : 'Paid')].filter(Boolean).join('. ')).join('\n');
    },
  },
  ask_for_job: {
    description: (type) => type.ask,
    parameters: { what: str('What they want, in a few words'), day: str('The day as YYYY-MM-DD'), time: str('The time, like 17:30, when they gave one'), address: str('Where, when it matters'), name: str('Their name') }, required: ['what', 'day'],
    run: async (x, a) => {
      if (!x.person.phone) return NO_NUMBER;
      if (!isDay(a.day) || a.day < today()) return 'That day has passed or is not clear. Ask which day they mean.';
      const j = await x.book.addJob({ phone: x.person.phone, name: a.name || x.person.name, what: a.what, day: a.day, time: a.time, address: a.address, by: 'agent' }, { id: x.id('job'), stage: x.book.type.jobs.stages[0].key });
      x.set({ needs: `${x.book.type.jobs.stages[0].label}: ${j.what}, ${niceDay(j.day)}${j.time ? ` ${j.time}` : ''}`, needsAt: Date.now() });
      return `Written down as number ${j.no}. It is a request: say the team will confirm it.`;
    },
  },
  my_membership: {
    description: 'Looks up the plan of this customer, until when it is paid, and what they owe.', parameters: {}, required: [],
    run: async (x) => {
      if (!x.person.phone) return NO_NUMBER;
      const c = await x.book.findCustomer(x.person.phone);
      if (c?.left) return `${c.name}. Their membership was stopped. They are welcome back: use ask_team to start it again.`;
      if (!c?.paidUntil && c?.debt) return `${c.name}. No plan is recorded, but they owe ${usd(c.debt)} from before.`;
      if (!c?.paidUntil) return 'No membership is recorded for this number. If they say they are a member, use ask_team.';
      return `${c.name}. Plan: ${c.plan || 'not written down'}. ${c.paidUntil < today() ? 'It ended on' : 'Paid until'} ${niceDay(c.paidUntil)}.${c.owed ? ` They owe ${usd(c.owed)}${c.debt ? ` in all, of which ${usd(c.debt)} is old debt from before` : ''}.` : ''}${c.price ? ` The plan is ${usd(c.price)} each time.` : ''}`;
    },
  },
  says_paid: {
    description: 'They say they have paid or send proof of payment. The team checks it.', parameters: { amount: str('What they paid, when they said it'), reference: str('EcoCash or bank reference, when they gave it') }, required: [],
    run: async (x, a) => { let c = null; try { c = cents(a.amount); } catch { /* not a clear number */ } x.set({ needs: `Says they paid${c ? ` ${usd(c)}` : ''}${a.reference ? `, reference ${text(a.reference, 40)}` : ''}. Please check.`, needsAt: Date.now() }); return 'Thank them and say the team will check it. Do not say it arrived.'; },
  },
};
export const toolsFor = (type) => ['ask_team', 'not_for_us', 'stop_messages', 'save_name', 'work_out_price', ...type.tools];
