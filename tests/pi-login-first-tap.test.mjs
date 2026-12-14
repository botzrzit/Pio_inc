import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const code = fs.readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
const span = (a, b) => code.slice(code.indexOf(a), code.indexOf(b));
const fixtureCode =
  span('function _updatePiLoginButtons()', '// ── استدعاء الـ Backend') +
  span('let _piInited = false;', '// Shows the list of missing');
const millis = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const nodes = new Map(), scripts = [], alerts = [], screens = [];
  const activeTimers = new Map();
  let nextTimer = 0;
  const makeNode = () => ({
    style: {}, attributes: {}, disabled: false, classList: {contains: () => true},
    children: [], setAttribute(k, v) {this.attributes[k] = v;},
    appendChild(x) {this.children.push(x); if (x.id) nodes.set(x.id, x);},
    querySelector(selector) {return nodes.get(selector.slice(1));},
    insertBefore(x) {this.appendChild(x);},
    remove() {this.removed = true;}
  });
  for (const id of ['piLogin', 'btnPiLoginSplash', 'piLoginMsg', 'splash', 'piUserBadge', 'buildInfo']) {
    nodes.set(id, Object.assign(makeNode(), {id}));
  }
  const context = vm.createContext({
    document: {
      getElementById: id => nodes.get(id),
      createElement: makeNode,
      querySelectorAll: () => [nodes.get('btnPiLoginSplash'), nodes.get('btnPiLoginMain')].filter(Boolean),
      head: {appendChild: x => scripts.push(x)},
      body: makeNode()
    },
    window: {location: {search: '', ancestorOrigins: []}},
    navigator: {userAgent: 'PiBrowser'}, URLSearchParams,
    GS: {piUser: null}, i18n: () => 'Login with Pi', setSplashBG(){},
    showScreen: id => screens.push(id), alert: x => alerts.push(x),
    loadLocal(){}, async cloudLoad(){}, onIncompletePaymentFound(){},
    console: {error(){}},
    setTimeout(fn, ms) {activeTimers.set(++nextTimer, {fn, ms}); return nextTimer;},
    clearTimeout: id => activeTimers.delete(id)
  });
  vm.runInContext('let _piAccessToken = null; const BUILD_ID = "test";\n' + fixtureCode, context);
  context._ensureLoginUI();
  return {context, nodes, scripts, alerts, screens, activeTimers};
}
const authResult = {accessToken:'fixture-token',user:{uid:'local-test',username:'tester'}};

test('one click calls Pi.authenticate immediately once the shared init handshake resolves', async () => {
  const {context, nodes, scripts, screens, activeTimers} = fixture();
  let doneInit, authCalls = 0;
  context.Pi = {
    init: () => new Promise(resolve => {doneInit = resolve;}),
    authenticate(scopes, paymentCallback) {
      authCalls++;
      assert.deepEqual(Array.from(scopes), ['username', 'payments']);
      assert.equal(paymentCallback, context.onIncompletePaymentFound);
      return Promise.resolve(authResult);
    }
  };
  const boot = context._loadPiSdk();
  await millis();
  assert.equal(nodes.get('btnPiLoginMain').disabled, true);
  assert.equal(authCalls, 0);
  doneInit();
  assert.equal(await boot, true);
  assert.equal(nodes.get('btnPiLoginMain').disabled, false);
  assert.equal(scripts.length, 0);
  const tap = nodes.get('btnPiLoginMain').onclick();
  assert.equal(authCalls, 1, 'no app-level await before the click invokes Pi.authenticate');
  assert.equal(await tap, true);
  assert.equal(context.GS.piUser.username, 'tester');
  assert.deepEqual(screens, ['splash']);
  assert.equal(activeTimers.size, 0);
});

test('a cold login shares the one script and does not prompt twice on double-click', async () => {
  const {context, scripts, screens, activeTimers} = fixture();
  let authCalls = 0;
  const boot = context._loadPiSdk();
  const tap = context.piAuth({stay:true});
  assert.equal(await context.piAuth({stay:true}), false);
  assert.equal(scripts.length, 1);
  context.Pi = {init: async () => {}, authenticate: async () => {authCalls++; return authResult;}};
  scripts[0].onload();
  assert.equal(await boot, true);
  assert.equal(await tap, true);
  assert.equal(authCalls, 1);
  assert.deepEqual(screens, []);
  assert.equal(activeTimers.size, 0);
});

test('an SDK script failure or init rejection is not memoized forever', async () => {
  const {context, scripts, nodes, activeTimers} = fixture();
  const boot = context._loadPiSdk();
  const {fn:scriptTimeout} = [...activeTimers.values()].find(x => x.ms === 8000);
  scriptTimeout();
  assert.equal(await boot, false);
  assert.equal(scripts[0].removed, true);
  assert.equal(nodes.get('btnPiLoginMain').disabled, false);
  const tap = context.piAuth({stay:true});
  let attempts = 0;
  context.Pi = {
    init: async () => {if (++attempts === 1) throw Error('offline');},
    authenticate: async () => authResult
  };
  assert.equal(scripts.length, 2);
  scripts[1].onload();
  assert.equal(await tap, false);
  assert.equal(nodes.get('btnPiLoginMain').disabled, false);
  assert.equal(await context.piAuth({stay:true}), true);
  assert.equal(attempts, 2);
  assert.equal(activeTimers.size, 0);
});

test('cancelled Pi consent leaves identity unchanged and does not try to sign in as guest', async () => {
  const {context, nodes, screens, activeTimers} = fixture();
  let calls = 0;
  context.Pi = {init() {}, authenticate: async () => {calls++; throw Error('User consent cancelled');}};
  await context._loadPiSdk();
  assert.equal(await context.piAuth(), false);
  assert.equal(calls, 1);
  assert.equal(context.GS.piUser, null);
  assert.deepEqual(screens, []);
  assert.match(nodes.get('piLoginMsg').textContent, /User consent cancelled/);
  assert.equal(activeTimers.size, 0);
});
