# Lydweb Agent

An assistant that answers a business's WhatsApp, and a portal to run the business from. Lydweb makes the business (there is no signing up) and picks the kind of
business (laundry or gym for now), says what customers should know, scans a QR code, and the agent starts answering.

| Kind | What the portal keeps | What the agent does by itself |
|---|---|---|
| Laundry | Orders and their steps, prices, customers | Says how far an order is, works out prices, writes down collections |
| Gym | Members and plans, payments and receipts, who is overdue and by how much, reminders, notices, monthly report, bookings | Says when a plan ends and what is owed, passes on notices, gives prices and classes, writes down bookings and "I have paid" |

To add a kind of business, add it to `server/types.js` (and an icon in `web/src/pages/Setup.jsx`). The setup, the
portal and the agent follow.

## Try it on this computer

```
npm --prefix server install && npm --prefix web install && npm --prefix connector install --ignore-scripts
npm start            # the portal: http://localhost:4370   what Firebase holds: http://localhost:4035
npm run whatsapp     # in a second window: links to the real WhatsApp
npm test             # stop npm start first
```

`npm start` uses Firebase's emulators and a made-up `demo-` project: nothing touches the real one. The WhatsApp link is
real, so link a number that is meant for trying out. It needs two files that are never committed:

- `server/.secret.local`: `GEMINI_API_KEY=...`
- `connector/.env`: `GOOGLE_CLOUD_PROJECT=demo-lydweb-agent`, `FIRESTORE_EMULATOR_HOST=127.0.0.1:8115` and
  `SESSION_KEY=` (from `openssl rand -hex 32`)

The emulators start one answer at a time, and do not run the functions that go by the clock. `server/clock.js`, started by
`npm start`, sends reminders and notices in their place.

## How it fits together

```
customer's WhatsApp ⇄ connector ⇄ Firestore ⇄ Cloud Functions ⇄ Gemini
                                      ⇅
                          portal (web and Android) through the function `agent`
```

| Part | Runs on | Does |
|---|---|---|
| `web/` | Firebase Hosting, and the same screens as an Android app | The portal |
| `server/` `agent` | Cloud Functions | The portal's address: checks who asks and what they may do |
| `server/` `agentAnswer` | Cloud Functions, woken by each message | Answers a chat |
| `server/` `agentSweep` | Cloud Functions, every minute | Picks up chats that were left behind |
| `connector/` | One small computer that is always on | Holds the WhatsApp links. A function cannot: it stops between messages |

**Many messages at once.** Every message is saved before anybody thinks about it (`server/queue.js`). One server at a time
works on a chat, and different chats never wait for each other: 80 chats a server, up to 25 servers. An answer and the note
that it was answered are saved together, so nothing is answered twice, and what a crashed server left is found by the sweep.
A business can link several numbers (`NUMBERS`, 5): each has its own document in `agentLinks`. A customer has one chat whichever number
they write to, answered from the number of their last message. Several connectors share the links; when one stops, the others take over. Each holds up to 150 (`MOST_LINKS`), a number not
yet tested with that many real WhatsApps. Limits are in `server/config.js`.

**What the agent may say.** Only what the owner wrote and what its tools answer (`server/tools.js`). The tools only look up the
person who is writing. An amount that is written nowhere is never sent: the team is asked instead. It keeps quiet only in private
chats and where it is switched off: for the whole business, or in one chat. When somebody of the business writes in a chat it stays on, does not answer what
they answered, and goes on from what they wrote. Asked if it is a robot, it says so.

**Handing over.** Under Agent, Handover, the owner sets who takes over (`alert`, `alertName`). When a customer wants a person, that one gets
a WhatsApp message from another number than their own, and the customer hears the name; the number only when `alertShare` is on.

**Reminders and notices.** Each WhatsApp number sends 10 a day at most (the owner can change it, up to 20), inside the hours
and days the owner chose, each at another time. `agentMorning` gives the reminders of the day their times at 5:05; what does not
fit goes on the next days. `agentSweep` sends each minute what is due, and writes the words only then, so somebody who paid
meanwhile gets nothing. Numbers are counted by their phone number, so linking one again does not give it a new day. Reminders >
Progress shows what each number sent and whether everything was done. See the top of `server/plan.js` for what is stored; it is
deleted after 90 days. Answers, receipts and booking messages do not count and never wait.

**Privacy.** Only the functions and the connector can read Firestore. The WhatsApp links are stored encrypted, with a key that is
not in Firestore (`SESSION_KEY`; losing it means every business scans again). What customers write goes to Google's Gemini.

## Lydweb's own dashboard

The admin signs in on the same page as everybody else and gets another menu: businesses, subscriptions, invoices, payments,
settings (`server/office.js`, `web/src/admin/`). No page can make somebody an admin; only this does, with the password as input:

```
read -rs P && printf %s "$P" | GOOGLE_CLOUD_PROJECT=<project> node server/admin.js <phone or email> "<name>"
```

The admin can give anybody a new password and open any business (header `X-Shop`): there they can do what its owner can, and the
history of the business shows it with the admin's name.

A new business gets its first invoice at once (setup fee, and the first month when it starts that day). After that
`agentMorning` makes an invoice each month and `agentSweep` sends it on WhatsApp between 8:00 and 18:00, from the linked
number chosen under Settings, as a PDF (`connector/pdf.js`; only its words are stored). When a payment is recorded, the invoice with the
payment on it goes out at once, and customers of a business get a receipt the same way. A month is never invoiced twice. Pausing a subscription stops the agent of that business.

**Money.** Prices and sums are in US dollars. Every payment has a method and a currency (US dollar, ZiG, Rand); for another
currency the rate of the day is typed in, and both amounts are kept (`took` in `server/util.js`).

## Android

```
npm --prefix web run android:debug      # for a tablet of our own; can be switched to the test server
npm --prefix web run android:release    # talks to the live server; signed with the key in web/android/key.properties
```

It needs `JAVA_HOME` (Java 21, Android Studio's `jbr` works) and `ANDROID_HOME`.

It is the same portal, so a new page is in the app after a new build. Only two things are the app's own (`web/src/phone.js`,
`PhonePlugin.java`): Android's back button, and printing or saving as PDF. On a phone, linking WhatsApp starts with a code
to type in, because nobody can scan their own screen.

## The live server

The portal is at https://lydweb-agent.web.app. `firebase deploy --only functions:agent,hosting` puts a new version live. Never deploy
the Firestore rules from here without looking at the other Lydweb products: they share one set. Google's timer does not exist in
Johannesburg, so `agentSweep` and `agentMorning` run in Belgium.

What a new project needs once: `firebase functions:secrets:set GEMINI_API_KEY`, `WEB_API_KEY` in `server/.env.<project>`, the hosting
site `lydweb-agent`, and for the account `lydweb-products` the roles `eventarc.eventReceiver` on the project and `run.invoker` on
the service `agentanswer` (without it the agent never answers: 403 in its log). The admin account is made with `server/admin.js`.

The connector runs on the always-on machine `lydweb-connector` (Google's free size, `us-central1-a`). Nothing can connect to it. Its account may
only use the database, write logs and read `AGENT_SESSION_KEY`; without that key every WhatsApp must be linked again. `connector/machine.sh` is
what it does when it starts. A new version (give it the next number):

```
gcloud builds submit --config connector/build.yaml --substitutions _V=2 .
gcloud compute instances add-metadata lydweb-connector --zone us-central1-a --metadata image=us-central1-docker.pkg.dev/<project>/lydweb/connector:2
gcloud compute instances reset lydweb-connector --zone us-central1-a
```

The Android app uses the live server. The admin can switch one device to the test server and back under Settings.
There are two test servers, and the app takes the first that answers: `npm start` on the computer it is plugged into
(`adb reverse tcp:5031 tcp:5031`), otherwise the one in the cloud. That one is the same program as `agentTest` and `agentTestAnswer`
(which needs `run.invoker` too), with the database `lydweb-test`, accounts of its own, and the program `connector-test` on the machine.
Its admin is made with `DATABASE=lydweb-test` before `server/admin.js`.

## Good to know

- Linking uses WhatsApp Web through [Baileys](https://github.com/WhiskeySockets/Baileys), not WhatsApp's official service.
  WhatsApp can block a number that uses it. The agent only answers, and at a normal pace, but the risk is there.
- Not in it yet: pictures and voice notes (the agent asks people to type), paying online,
  taking payment for Lydweb Agent itself, closing an account.

## Finding a shop's Facebook page
`server/places.json.gz` lists Zimbabwean businesses with a Facebook page, from [Overture Maps](https://overturemaps.org) places (open data, CDLA-Permissive-2.0). `tools/places.py` makes a newer one. A page is read once, when its owner picks it, and only what Facebook shows without signing in. If Facebook refuses (possible from Google's servers: try it after deploying), the setup gets the name and address from the list.
