import { test } from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "../store.mjs";
import { createClassBilling } from "../classroomBilling.mjs";

const teacher = { uid: "teacher", isAnonymous: false };
const other = { uid: "second", isAnonymous: false };
const sync = { action: "sync", transactionId: "1234567890" };
const prepare = { action: "prepare" };
const hour = 3600000;

async function setup(t) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const state = { now: 1800000000000, ids: [], rows: [] };
  const service = createClassBilling(db, { now: () => state.now, lookup: async id => {
    state.ids.push(id);
    return state.rows;
  } });
  const { account } = await service.handle(teacher, prepare);
  const purchase = { appAccountToken: account.toUpperCase(), originalTransactionId: "123456789",
    productId: "bookser_class_monthly", type: "Auto-Renewable Subscription", inAppOwnershipType: "PURCHASED",
    status: 1, expiresDate: state.now + 30 * 24 * hour };
  state.rows = [purchase];
  return { service, state, purchase };
}

test("teachers need configured verification, a real account and an Apple subscription bound to their own UUID", async t => {
  const { service, state, purchase } = await setup(t);
  assert.equal(service.grantFor(teacher.uid), null);
  await assert.rejects(service.handle({ uid:"guest", isAnonymous:true }, prepare), {code:"teacher-required"});
  await assert.rejects(service.handle(teacher, { ...sync, transactionId: "not-apple" }), {code:"bad-request"});
  assert.equal(state.ids.length, 0);
  await service.handle(other, prepare);
  await assert.rejects(service.handle(other, sync), {code:"wrong-account"});
  for (const change of [{productId:"bookser_pro_monthly"}, {type:"Consumable"}, {inAppOwnershipType:"FAMILY_SHARED"}, {appAccountToken:undefined}]) {
    state.now += 6000;
    state.rows = [{ ...purchase, ...change }];
    await assert.rejects(service.handle(teacher, sync), {code:"wrong-account"});
  }
  assert.equal(service.grantFor(teacher.uid), null);
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  await assert.rejects(createClassBilling(db, { lookup:null }).handle(teacher, prepare), {code:"billing-unavailable"});
});

test("plan is derived from verified data, handles upgrade, grace, revocation and expiry", async t => {
  const { service, state, purchase } = await setup(t);
  const call = () => service.handle(teacher, { ...sync, plan:"school", maxClasses:999 });
  assert.equal((await call()).grant.maxClasses, 1);
  await assert.rejects(call(), {code:"busy"});
  state.now += 6000;
  purchase.productId = "bookser_school_monthly";
  purchase.status = 4;
  assert.equal((await call()).grant.maxClasses, 10);
  assert.equal(service.grantFor(other.uid), null);
  for (const change of [{ revocationDate: state.now }, { status: 5 }, { isUpgraded:true }, { expiresDate:state.now }]) {
    state.now += 6000;
    state.rows = [{ ...purchase, ...change }];
    assert.equal((await call()).grant, null);
  }
});

test("background renewal uses the original transaction, and a late response cannot resurrect a deleted teacher", async t => {
  const { service, state, purchase } = await setup(t);
  await service.handle(teacher, sync);
  state.now += 25 * hour;
  assert.equal(service.grantFor(teacher.uid), null);
  purchase.productId = "bookser_school_monthly";
  await service.refreshDue();
  assert.equal(state.ids.at(-1), purchase.originalTransactionId);
  assert.equal(service.grantFor(teacher.uid).maxClasses, 10);
  state.now += 6100;
  const pending = service.handle(teacher, sync);
  service.remove(teacher.uid);
  await assert.rejects(pending, {code:"conflict"});
  assert.equal(service.grantFor(teacher.uid), null);
});
