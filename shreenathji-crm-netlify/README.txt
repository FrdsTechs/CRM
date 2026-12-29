SHREENATHJI AIRWAYS CRM

The whole CRM is one file: index.html. Double-click it to open it in the browser.

Put it online (Netlify)
1. Go to https://app.netlify.com/drop and drag this whole folder (or the zip) onto the page.
2. Netlify gives you a link such as https://random-name.netlify.app - send that to your client.
3. Optional live flight lookup: create a free key at aviationstack.com, then in Netlify
   Site settings > Environment variables add AVIATIONSTACK_KEY. Redeploy once.

Demo logins: master / master@123, rutvik / rutvik@123, arpit / arpit@123 (change them in Partners).

Where the data is
- Data is stored in each browser (localStorage). Partners on different computers do not see each
  other's data, and two computers can create the same booking number.
- Data belongs to the address where the CRM was opened. To keep your old data, put the new version at
  the SAME web address as before (or replace the same file on the computer).
- Clearing the browser data deletes the CRM data.
- The logins are a simple lock only. Anyone who can use the computer can read the saved data.

Updating from the earlier version
The first time the new version opens, it updates the saved data by itself: bookings get new numbers
(SAW-YY-MM-0001), bill numbers stay the same, Combo Plan becomes Service Package. A copy of the data
as it was before is kept in the same browser under the name sna_crm_v1_before_update.

Internet is needed for the invoice PDF, WhatsApp and live flight lookup. Everything else works without it.
