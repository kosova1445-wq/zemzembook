// Proposal for native worker integration. No database or mail calls.
const HOUR=3600000;
const t=x=>Number.isFinite(Date.parse(x))?Date.parse(x):NaN;
function eligible(cart,customer,now,rollout){
  const age=now-t(cart?.updatedAt),consent=t(customer?.consentAt),start=t(rollout);
  return Boolean(Number.isFinite(now)&&Number.isFinite(start)&&Number.isFinite(consent)&&consent>=start&&consent<=now&&
    customer?.remindersEnabled===true&&customer.emailConfirmed===true&&!customer.disabled&&!customer.admin&&!customer.suppressed&&
    (!customer.revokedAt||(Number.isFinite(t(customer.revokedAt))&&t(customer.revokedAt)<consent))&&
    cart?.status==='abandoned'&&t(cart.updatedAt)>=start&&age>=24*HOUR&&age<=72*HOUR&&
    Array.isArray(cart.eligibleUnownedBookIds)&&cart.eligibleUnownedBookIds.length>0&&Number(cart.authoritativeTotal)>0&&
    !cart.converted&&!cart.reminderQueued&&!cart.reminderSent);
}
module.exports={eligible};
