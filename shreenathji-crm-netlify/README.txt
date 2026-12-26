SHREENATHJI AIRWAYS CRM

All partners now share one online database, so drag-and-drop deployment (Netlify Drop) no longer works.
The site must be connected to this GitHub repository.

FIRST SETUP (once)
1. In Netlify open your EXISTING CRM site (keep the same web address, otherwise old data cannot be imported).
   Link the site to this GitHub repository:
     Base directory:       shreenathji-crm-netlify
     Build command:        (leave empty)
     Publish directory:    shreenathji-crm-netlify/public
     Functions directory:  shreenathji-crm-netlify/netlify/functions
2. In the site's Environment variables add:
     CRM_MASTER_PASSWORD   your own master password, at least 8 characters
     AVIATIONSTACK_KEY     optional, for live flight lookup (free key from aviationstack.com)
3. Deploy. Sign in with username "master" and the password from step 2.

BRING IN THE OLD DATA (once on every computer that used the old CRM)
1. On that computer and in the same browser, open the CRM at the same web address as before.
2. Sign in as master, open Settings, press "Import old data from this browser".
3. Old bookings get new numbers (SAW-YY-MM-0001). Bill numbers stay the same. If two computers had
   issued the same bill number, the second one gets a letter at the end and is shown to you.
4. In Partners set a new password for each partner. The old demo passwords no longer work.
Import before entering new bookings, so the oldest bookings get the lowest numbers.
The old data stays in the browser; nothing is deleted from it.

GOOD TO KNOW
- WhatsApp messages are sent by staff: the app prepares the message, you press Send in WhatsApp.
  A customer whose WhatsApp switch is off gets no messages or reminders.
- Forgot the master password? Change CRM_MASTER_PASSWORD in Netlify, deploy again and sign in with it.
- A copy of the database is kept for each of the last 30 days on which it was used
  (Netlify > Blobs > store "crm" > backup/...).
- Netlify plans have monthly usage limits. Check the Usage page in Netlify from time to time.

FOR DEVELOPERS
  npm install     npm test     npm run dev   (http://localhost:8899, master / local-test-only)
