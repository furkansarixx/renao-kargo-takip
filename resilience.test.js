const { test } = require('node:test');
const assert = require('node:assert/strict');
const { catalogCache } = require('./resilience');
test('cache only a matching catalog query and expire during outages', async () => {
  let now = 0, calls = 0;
  const search = catalogCache(async term => {
    calls++;
    if (now) throw Error('offline');
    return [term];
  }, 2, () => now);
  assert.deepEqual(await Promise.all([search('A'), search('A')]), [['A'], ['A']]);
  assert.equal(calls, 1);
  now = 301000;
  assert.deepEqual(await search('A'), ['A']);
  await assert.rejects(search('B'));
  now = 3700000;
  await assert.rejects(search('A'));
});
test('check order identity on every request and retry transient failure', async () => {
  process.env.SHOPIFY_SHOP = 'example.myshopify.com';
  process.env.SHOPIFY_ADMIN_ACCESS_TOKEN = 'unit-test';
  const original = global.fetch;
  let calls = 0;
  global.fetch = async url => {
    assert.equal(new URL(url).hostname, 'example.myshopify.com');
    if (++calls === 1) return new Response('', {status:503});
    return Response.json({orders:[{name:'#123',email:'user@example.com',fulfillments:[{tracking_number:'123456',tracking_company:'Hepsijet'}]}]});
  };
  const {server} = require('./index');
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  try {
    const api = 'http://127.0.0.1:'+server.address().port;
    const check = email => original(api+'/api/verify-order',{method:'POST',body:JSON.stringify({email,orderNumber:'123'})});
    assert.equal((await original(api+'/ready')).status,200);
    assert.equal((await check('user@example.com').then(r=>r.json())).trackingNumber,'123456');
    assert.equal((await check('other@example.com')).status,404);
    assert.equal(calls,3);
  } finally {
    server.close();
    global.fetch = original;
  }
});
