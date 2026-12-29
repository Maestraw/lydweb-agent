// What is different for each kind of business. To add a kind, add it here: the portal, the agent and the rules read this file.
//
// fields: what the setup asks, and the agent knows. items: what is on the price list. jobs: what gets done for a customer and
// the steps it goes through; a step with `tell` can send that message. members: customers pay for a period.
// tools: what the agent may do by itself, from the list in tools.js.
export const TYPES = {
  laundry: {
    label: 'Laundry or dry cleaner', customer: ['Customer', 'Customers'],
    fields: [
      { key: 'turnaround', label: 'How long does it take?', hint: 'Example: 24 hours for wash and fold, 3 days for dry cleaning' },
      { key: 'collects', label: 'Do you collect and deliver? Where, and what does it cost?', hint: 'Example: Free in Avondale over $10, otherwise $3', long: true },
      { key: 'limits', label: 'Anything you do not wash?', hint: 'Example: leather, carpets bigger than 3 metres' },
    ],
    items: { label: 'Price list', one: 'item', hint: 'Units: each, per kg, per pair', units: ['each', 'kg', 'pair', 'load'], start: [['Wash and fold', 'kg'], ['Wash and iron', 'kg'], ['Suit, dry cleaned', 'each'], ['Blanket or duvet', 'each'], ['Curtains', 'kg']] },
    jobs: {
      label: ['Order', 'Orders'], when: 'Ready by',
      stages: [
        { key: 'asked', label: 'Asked for collection' },
        { key: 'received', label: 'Received', tell: 'Hi {name}, we have received your laundry. Your order number is {no}. {shop}' },
        { key: 'washing', label: 'Washing' },
        { key: 'ready', label: 'Ready', tell: 'Hi {name}, your clothes are ready. Order {no}. {owing} {shop}' },
        { key: 'done', label: 'Collected', end: true },
      ],
    },
    tools: ['my_jobs', 'ask_for_job'],
    ask: 'Books a collection of dirty laundry. Only when the business collects. Ask for the address, the day and roughly what there is, one question at a time, before calling this.',
    guide: 'People mostly ask if their clothes are ready, what things cost, and if you can collect. Say clothes are ready only when my_jobs says Ready.',
    tryAsk: ['Are my clothes ready?', 'How much is a suit?', 'Can you collect from my house tomorrow?'],
  },
  gym: {
    label: 'Gym or fitness centre', customer: ['Member', 'Members'], members: true,
    fields: [
      { key: 'classes', label: 'Classes, with days and times', hint: 'Example: Aerobics Mon and Wed 17:30, Spinning Sat 08:00', long: true },
      { key: 'trainers', label: 'Personal trainers: who, and what does it cost?', hint: 'Example: Tino, $10 a session', long: true },
      { key: 'joining', label: 'What does someone need to join?', hint: 'Example: ID and a $5 joining fee' },
      { key: 'has', label: 'What does the gym have?', hint: 'Example: weights, treadmills, showers, parking' },
    ],
    items: { label: 'Plans and prices', one: 'plan', hint: 'How long each plan runs', units: ['month', '3 months', '6 months', 'year', 'week', 'day', 'each'], start: [['Monthly membership', 'month'], ['Three months', '3 months'], ['Day pass', 'day']] },
    jobs: {
      label: ['Booking', 'Bookings'], when: 'Day',
      stages: [
        { key: 'asked', label: 'Asked' },
        { key: 'booked', label: 'Confirmed', tell: 'Hi {name}, your booking is confirmed: {what}, {when}. See you then. {shop}' },
        { key: 'done', label: 'Came', end: true },
      ],
    },
    tools: ['my_membership', 'my_jobs', 'ask_for_job', 'says_paid'],
    ask: 'Asks for a place in a class, a trainer session or a first visit. Find out what and which day and time before calling this. The team still has to confirm it.',
    guide: 'People mostly ask about prices, opening times, classes, and when their membership ends. Never say a payment has arrived: the team checks that.',
    remind: {
      before: 'Hi {name}, your membership at {shop} ends on {date}. It is {price} to carry on. {debt} {pay}',
      due: 'Hi {name}, your membership at {shop} ends today. It is {price} to carry on. {debt} {pay}',
      late: 'Hi {name}, your membership at {shop} ended on {date} and {owed} is due. {pay} If you have already paid, please tell us so we can put it right.',
      debt: 'Hi {name}, you still have an old balance of {owed} at {shop}. {pay} If you have already paid, please tell us so we can put it right.',
    },
    tryAsk: ['How much is it per month?', 'When does my membership end?', 'Can I come for aerobics on Monday?'],
  },
};
/** How long a plan of this unit runs, or null when it is not for a period. */
export const PERIOD = { month: { months: 1 }, '3 months': { months: 3 }, '6 months': { months: 6 }, year: { months: 12 }, week: { days: 7 }, day: { days: 0 } };
export const stageOf = (type, key) => (key === 'cancelled' ? { key, label: 'Cancelled', end: true } : TYPES[type].jobs.stages.find((s) => s.key === key));
