// Live flight lookup for the CRM. Set AVIATIONSTACK_KEY in Netlify > Site settings > Environment variables.
exports.handler = async (e) => {
  const h = { 'content-type': 'application/json' };
  const no = ((e.queryStringParameters || {}).no || '').replace(/\s/g, '');
  const key = process.env.AVIATIONSTACK_KEY;
  const out = (o) => ({ statusCode: 200, headers: h, body: JSON.stringify(o) });
  if (!key || !no) return out({ found: false, reason: 'no key or flight number' });
  try {
    const r = await fetch(`http://api.aviationstack.com/v1/flights?access_key=${key}&flight_iata=${encodeURIComponent(no)}&limit=1`);
    const f = ((await r.json()).data || [])[0];
    if (!f) return out({ found: false });
    return out({ found: true, airline: f.airline && f.airline.name,
      from: f.departure.iata + ' – ' + (f.departure.airport || ''),
      to: f.arrival.iata + ' – ' + (f.arrival.airport || ''),
      time: (f.departure.scheduled || '').slice(11, 16) });
  } catch (err) { return out({ found: false }); }
};
