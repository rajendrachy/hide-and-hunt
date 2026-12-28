import assert from 'node:assert/strict';

process.env.DATABASE_URL = '';
const { addResult, getProfile, updateCosmetic } = await import('../server/db');

const id = 'cosmetics-test-player';
await addResult(id, 1000, true, 'survivor');
assert.equal((await getProfile(id)).coins, 200);

const purchase = await updateCosmetic(id, 'buy', 'outfit_ember');
assert.ok('profile' in purchase);
if ('profile' in purchase) {
  assert.equal(purchase.profile.coins, 80);
  assert.ok(purchase.profile.cosmetics.owned.includes('outfit_ember'));
}

const equip = await updateCosmetic(id, 'equip', 'outfit_ember');
assert.ok('profile' in equip);
if ('profile' in equip) assert.equal(equip.profile.cosmetics.equipped.outfit, 'outfit_ember');

const duplicate = await updateCosmetic(id, 'buy', 'outfit_ember');
assert.ok('error' in duplicate && duplicate.status === 409);

const locked = await updateCosmetic(id, 'equip', 'outfit_frost');
assert.ok('error' in locked && locked.status === 403);

const tooExpensive = await updateCosmetic(id, 'buy', 'outfit_void');
assert.ok('error' in tooExpensive && tooExpensive.status === 400);

console.log('cosmetics: all passed');
