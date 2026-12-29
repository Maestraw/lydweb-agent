// Every number that may need changing, in one place. An environment variable with the same name wins over the value here.
const num = (name, value) => { const v = Number(process.env[name]); return process.env[name] && Number.isFinite(v) ? v : value; };
export const CONFIG = {
  MODEL: process.env.MODEL || 'gemini-3.6-flash',
  QUIET_MS: num('QUIET_MS', 3000), // wait this long after the last message, so three quick messages get one answer
  LEASE_MS: num('LEASE_MS', 90000), // how long one server may work on a chat before another may take over
  MODEL_MS: num('MODEL_MS', 25000), // longest wait for one answer from the model
  TRIES: num('TRIES', 4), // then a person is asked
  HISTORY: num('HISTORY', 16), // messages the agent reads back
  CHAT_PER_HOUR: num('CHAT_PER_HOUR', 25), // two bots talking to each other stop here
  FREE_REPLIES: num('FREE_REPLIES', 500), // agent replies a month for a new business
  PAUSE_HOURS: num('PAUSE_HOURS', 4), // the agent keeps quiet this long after a person wrote in a chat
  STALE_HOURS: num('STALE_HOURS', 12), // older messages, found when WhatsApp was away, are shown but not answered
  NUMBERS: num('NUMBERS', 30), // most WhatsApp numbers for one business
  LATE_REMINDERS: num('LATE_REMINDERS', 4), // then the agent stops reminding somebody who does not pay
  DAILY: num('DAILY', 10), // reminders and notices a day from one WhatsApp number, until the owner changes it
  DAILY_MOST: num('DAILY_MOST', 20), // and what they can change it to
  KEEP_DAYS: num('KEEP_DAYS', 90), // how long the records of the sending are kept
  KEEP_WAITING: num('KEEP_WAITING', 7), // days a message waits for WhatsApp to be linked again
  SETUP_FEE: num('SETUP_FEE', 2000), // what Lydweb asks for, in cents, until the admin changes it
  MONTHLY_FEE: num('MONTHLY_FEE', 1000),
  DUE_DAYS: num('DUE_DAYS', 7), // days to pay an invoice
  INVOICE_FROM: num('INVOICE_FROM', 8), // invoices go out by themselves between these hours
  INVOICE_TO: num('INVOICE_TO', 18),
  INVOICE_QUIET_DAYS: num('INVOICE_QUIET_DAYS', 30), // the agent leaves the chat with somebody who got an invoice to a person
  MAX_TEXT: num('MAX_TEXT', 4000),
};
