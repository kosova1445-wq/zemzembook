const test=require('node:test'),assert=require('node:assert/strict'),{eligible}=require('./abandoned-cart-policy.cjs');
const now=Date.parse('2026-12-30T12:00:00Z'),rollout='2026-12-28T00:00:00Z';
const cart={status:'abandoned',updatedAt:'2026-12-29T06:00:00Z',eligibleUnownedBookIds:['synthetic'],authoritativeTotal:8};
const user={consentAt:'2026-12-28T08:00:00Z',emailConfirmed:true,remindersEnabled:true};
test('eligible explicit recent consent and valid unpaid cart',()=>assert.equal(eligible(cart,user,now,rollout),true));
for(const [name,c,u] of [
 ['legacy default',{}, {consentAt:null}],['revoked',{}, {revokedAt:'2026-12-29T09:00:00Z'}],['unconfirmed',{}, {emailConfirmed:false}],['admin',{}, {admin:true}],['suppressed',{}, {suppressed:true}],['future consent',{}, {consentAt:'2027-01-01T00:00:00Z'}],['old cart',{updatedAt:'2026-12-26T00:00:00Z'},{}],['new cart',{updatedAt:'2026-12-30T04:00:00Z'},{}],['converted',{converted:true},{}],['duplicate',{reminderQueued:true},{}],['free cart',{authoritativeTotal:0},{}],['owned or empty',{eligibleUnownedBookIds:[]},{}]
])test(name,()=>assert.equal(eligible({...cart,...c},{...user,...u},now,rollout),false));
