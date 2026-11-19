import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCENARIOS,
  createRun,
  stepRun,
  reconcileRun,
  syntheticReceipt,
  callerState,
  mountLab,
  bootExecutionLab,
  mountSiteUI,
  KARPATHY_SCENARIOS,
  KARPATHY_STAGES,
  createKarpathyRun,
  stepKarpathyRun,
  karpathyState,
  formatResultsTsv,
  PERIHELION_PLATES,
  QUAT_DEV,
  QUAT_COM,
  BEARING_TAU_SEC,
  MAX_SPIN_RAD_S,
  SETTLE_SPEED_RAD_S,
  quatNormalize,
  quatMultiply,
  quatFromAngularDelta,
  quatSlerpShortest,
  quatVisibleFace,
  quatToMatrix3d,
  createBearingState,
  computeReleaseVelocity,
  stepBearingPhysics,
} from '../engineering.mjs';

const advance = (run, count) => {
  for (let i = 0; i < count; i++) run = stepRun(run);
  return run;
};

const advanceKarpathy = (run, count) => {
  for (let i = 0; i < count; i++) run = stepKarpathyRun(run);
  return run;
};

// ============================================================================
// Original 13 Execution Lab tests (100% preserved)
// ============================================================================

test('normal run confirms exactly one dispatch with a bound receipt', () => {
  const run = advance(createRun(), 4);
  assert.equal(run.state, 'COMPLETED');
  assert.equal(run.dispatchCount, 1);
  assert.deepEqual(run.receipt, {
    operation: 'delivery/demo-01', destination: 'approved/demo', artifact: 'artifact/v1',
    id: 'receipt/demo-01', status: 'committed',
  });
  assert.deepEqual(run.journal.map(({ state }) => state), ['CREATED', 'VALIDATED', 'PREPARED', 'ATTEMPTING', 'COMPLETED']);
  assert.deepEqual(run.journal.map(({ revision }) => revision), [0, 1, 2, 3, 4]);
});

for (const [scenario, state] of [['evidence', 'BLOCKED_EVIDENCE'], ['policy', 'DENIED_POLICY'], ['mutation', 'REJECTED_MUTATION']]) {
  test(`${scenario} is rejected before any effect and cannot step past the gate`, () => {
    const run = advance(createRun(scenario), 8);
    assert.equal(run.state, state);
    assert.equal(run.dispatchCount, 0);
    assert.equal(run.receipt, null);
    assert.equal(stepRun(run), run);
    assert.equal(reconcileRun(run, syntheticReceipt(run)), run);
    if (scenario === 'mutation') {
      assert.equal(run.intent.artifact, 'artifact/v1');
      assert.equal(run.artifact, 'artifact/v2');
    }
  });
}

test('lost receipt leaves caller uncertain; reconciliation never redispatches', () => {
  const run = advance(createRun('timeout'), 4);
  assert.equal(run.state, 'UNCERTAIN');
  assert.equal(run.dispatchCount, 1);
  assert.equal(callerState(run).receipt, null);
  assert.equal(stepRun(run), run);
  const completed = reconcileRun(run, syntheticReceipt(run));
  assert.equal(completed.state, 'COMPLETED');
  assert.equal(completed.dispatchCount, 1);
  assert.equal(completed.revision, 5);
  assert.equal(stepRun(completed), completed);
  assert.equal(reconcileRun(completed, syntheticReceipt(completed)), completed);
});

for (const field of ['operation', 'destination', 'artifact', 'status', 'id']) {
  test(`reconciliation rejects a mismatched ${field}`, () => {
    const run = advance(createRun('timeout'), 4);
    const receipt = { ...syntheticReceipt(run), [field]: field === 'id' ? '' : 'unrelated' };
    const rejected = reconcileRun(run, receipt);
    assert.equal(rejected.state, 'UNCERTAIN');
    assert.equal(rejected.receipt, null);
    assert.equal(rejected.dispatchCount, 1);
    assert.equal(stepRun(rejected), rejected);
  });
}

test('absent provider receipt cannot establish completion', () => {
  const run = advance(createRun('timeout'), 4);
  assert.equal(reconcileRun(run, null).state, 'UNCERTAIN');
  assert.equal(syntheticReceipt(createRun()), null);
});

test('changed destination or operation invalidates prepared authority', () => {
  const prepared = advance(createRun(), 2);
  for (const changes of [{ destination: 'unapproved/demo' }, { operation: 'delivery/other' }]) {
    const run = stepRun({ ...prepared, ...changes });
    assert.equal(run.state, 'DENIED_POLICY');
    assert.equal(run.dispatchCount, 0);
  }
});

test('pure transitions preserve old snapshots and reject unknown scenarios', () => {
  const original = createRun();
  const snapshot = structuredClone(original);
  advance(original, 4);
  assert.deepEqual(original, snapshot);
  assert.throws(() => createRun('unknown'), RangeError);
});

// ============================================================================
// Karpathy Loop + Holdout Gate & Perihelion Exports tests
// ============================================================================

test('legacy and new module exports stay aligned', () => {
  assert.deepEqual(SCENARIOS, ['normal', 'timeout', 'evidence', 'policy', 'mutation']);
  assert.equal(bootExecutionLab, mountLab);
  assert.deepEqual(KARPATHY_SCENARIOS, [
    'verified_fix',
    'monkey_patched_assert',
    'null_test_failed',
    'transfer_hash_mismatch',
  ]);
  assert.deepEqual(KARPATHY_STAGES, [
    'BASELINE',
    'PATCH',
    'UNIT_CHECK',
    'HOLDOUT_CHECK',
    'COUNCIL_REVIEW',
    'KEEP',
  ]);
  assert.equal(PERIHELION_PLATES.length, 5);
});

test('verified_fix traverses full Karpathy Loop and commits KEEP to results.tsv', () => {
  const run = advanceKarpathy(createKarpathyRun('verified_fix'), 5);
  assert.equal(run.state, 'KEEP');
  assert.equal(run.worktreeHead, 'cand/3b8e10d');
  assert.equal(run.manifestVerified, true);
  assert.equal(run.vmPromptReleased, true);
  assert.equal(run.nullTestRedOnBase, true);
  assert.equal(run.unitSuite, 'pass');
  assert.equal(run.holdoutSuite, 'pass');
  assert.equal(run.councilVerdict, 'approved');
  assert.equal(run.failureCode, null);
  assert.deepEqual(run.journal.map(({ state }) => state), [
    'BASELINE',
    'PATCH',
    'UNIT_CHECK',
    'HOLDOUT_CHECK',
    'COUNCIL_REVIEW',
    'KEEP',
  ]);
  assert.deepEqual(run.resultsTsv, [
    { attempt: 1, commit: 'cand/3b8e10d', status: 'keep', reason: 'ALL_GATES_VERIFIED' },
  ]);
  assert.match(formatResultsTsv(run), /1\tcand\/3b8e10d\tkeep\tALL_GATES_VERIFIED/);
  assert.equal(stepKarpathyRun(run), run);
});

test('monkey_patched_assert passes mutable unit check, fails holdout + council, and triggers GIT_RESET_HARD', () => {
  const run = advanceKarpathy(createKarpathyRun('monkey_patched_assert'), 8);
  assert.equal(run.state, 'GIT_RESET_HARD');
  assert.equal(run.unitSuite, 'pass');
  assert.equal(run.holdoutSuite, 'fail');
  assert.match(run.councilVerdict, /assert\.equal/);
  assert.equal(run.worktreeHead, 'base/9f4c21a');
  assert.equal(run.candidateCommit, null);
  assert.equal(run.failureCode, 'MONKEY_PATCHED_ASSERT');
  assert.deepEqual(run.journal.map(({ state }) => state), [
    'BASELINE',
    'PATCH',
    'UNIT_CHECK',
    'HOLDOUT_CHECK',
    'COUNCIL_REVIEW',
    'GIT_RESET_HARD',
  ]);
  assert.deepEqual(run.resultsTsv, [
    { attempt: 1, commit: 'cand/3b8e10d', status: 'discard', reason: 'MONKEY_PATCHED_ASSERT' },
  ]);
  assert.equal(stepKarpathyRun(run), run);
});

test('null_test_failed rejects regression tests that pass on unchanged BASE via GIT_RESET_HARD', () => {
  const run = advanceKarpathy(createKarpathyRun('null_test_failed'), 8);
  assert.equal(run.state, 'GIT_RESET_HARD');
  assert.equal(run.nullTestRedOnBase, false);
  assert.equal(run.worktreeHead, 'base/9f4c21a');
  assert.equal(run.candidateCommit, null);
  assert.equal(run.failureCode, 'NULL_TEST_PASSED_ON_BASE');
  assert.deepEqual(run.journal.map(({ state }) => state), [
    'BASELINE',
    'PATCH',
    'UNIT_CHECK',
    'GIT_RESET_HARD',
  ]);
  assert.deepEqual(run.resultsTsv, [
    { attempt: 1, commit: 'cand/3b8e10d', status: 'discard', reason: 'NULL_TEST_PASSED_ON_BASE' },
  ]);
});

test('transfer_hash_mismatch blocks prompt release inside cloud VM before any patch', () => {
  const run = advanceKarpathy(createKarpathyRun('transfer_hash_mismatch'), 8);
  assert.equal(run.state, 'GIT_RESET_HARD');
  assert.equal(run.manifestVerified, false);
  assert.equal(run.vmPromptReleased, false);
  assert.equal(run.worktreeHead, 'base/9f4c21a');
  assert.equal(run.candidateCommit, null);
  assert.equal(run.failureCode, 'INPUT_TRANSFER_UNVERIFIED');
  assert.deepEqual(run.journal.map(({ state }) => state), ['BASELINE', 'GIT_RESET_HARD']);
  assert.deepEqual(run.resultsTsv, [
    { attempt: 1, commit: 'base/9f4c21a', status: 'crash', reason: 'INPUT_TRANSFER_UNVERIFIED' },
  ]);
});

test('Karpathy state machine is pure, exposes structured view, and rejects unknown scenarios', () => {
  const initial = createKarpathyRun('verified_fix');
  const snapshot = structuredClone(initial);
  const next = advanceKarpathy(initial, 3);
  assert.deepEqual(initial, snapshot);
  assert.equal(karpathyState(next).state, 'HOLDOUT_CHECK');
  assert.deepEqual(karpathyState(next).safetyGate, {
    macAccessLevel: 'off',
    githubConnected: false,
    creditSpendUsd: 0,
  });
  assert.throws(() => createKarpathyRun('invalid_mode'), RangeError);
});

// ============================================================================
// 3D Quaternion & Heavy Steel-Bearing Medallion Physics tests
// ============================================================================

test('quaternion basis, matrix3d column-major output, and visible face match canonical seals', () => {
  assert.equal(quatVisibleFace(QUAT_DEV), 'dev');
  assert.equal(quatVisibleFace(QUAT_COM), 'com');
  assert.equal(quatToMatrix3d(QUAT_DEV), 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)');
  assert.equal(quatToMatrix3d(QUAT_COM), 'matrix3d(-1,0,0,0,0,1,0,0,0,0,-1,0,0,0,0,1)');

  // Multi-axis composition stays unit-norm with zero gimbal singularity at 90deg pitch
  let q = [...QUAT_DEV];
  q = quatNormalize(quatMultiply(quatFromAngularDelta(Math.PI / 2, 0, 0), q));
  q = quatNormalize(quatMultiply(quatFromAngularDelta(0, Math.PI / 3, 0.25), q));
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9);
  assert.match(quatToMatrix3d(q), /^matrix3d\(/);
});

test('release velocity scales with drag aggression, caps at MAX_SPIN_RAD_S, and zeroes after pointer hold', () => {
  const gentle = computeReleaseVelocity(
    [
      { t: 0, drx: 0, dry: 0, drz: 0 },
      { t: 40, drx: 0.04, dry: 0.06, drz: 0 },
      { t: 80, drx: 0.04, dry: 0.06, drz: 0 },
    ],
    82,
  );
  const aggressive = computeReleaseVelocity(
    [
      { t: 0, drx: 0, dry: 0, drz: 0 },
      { t: 25, drx: -0.55, dry: 0.72, drz: 0.03 },
      { t: 50, drx: -0.62, dry: 0.84, drz: 0.04 },
    ],
    52,
  );
  const gentleSpeed = Math.hypot(...gentle);
  const aggressiveSpeed = Math.hypot(...aggressive);
  assert.ok(gentleSpeed > 1 && gentleSpeed < 4, `gentle speed ${gentleSpeed}`);
  assert.ok(aggressiveSpeed > 25 && aggressiveSpeed <= MAX_SPIN_RAD_S + 1e-9, `aggressive speed ${aggressiveSpeed}`);
  assert.ok(aggressive[0] < 0 && aggressive[1] > 0, 'preserves diagonal 3D spin direction');

  const heldStill = computeReleaseVelocity(
    [
      { t: 0, drx: 0, dry: 0, drz: 0 },
      { t: 30, drx: 0.5, dry: 0.5, drz: 0 },
    ],
    160,
  );
  assert.deepEqual(heldStill, [0, 0, 0]);
});

test('fast flick coasts smoothly for 6-9 seconds on bearings and settles upright without upside-down parking', () => {
  assert.equal(BEARING_TAU_SEC, 3.2);
  assert.equal(SETTLE_SPEED_RAD_S, 1.1);

  let state = {
    ...createBearingState('dev'),
    mode: 'spin',
    omega: [-14, 22, 1.5], // ~26.1 rad/s diagonal fast flick
    active: true,
  };
  let elapsed = 0;
  const dt = 1 / 60;
  while (state.active && elapsed < 15) {
    state = stepBearingPhysics(state, dt);
    elapsed += dt;
  }
  assert.equal(state.active, false, 'bearing spin eventually comes to rest');
  assert.ok(elapsed >= 6.0 && elapsed <= 9.6, `expected 6-9s heavy bearing spin, got ${elapsed.toFixed(2)}s`);
  const target = state.face === 'com' ? QUAT_COM : QUAT_DEV;
  const dot = Math.abs(
    state.q[0] * target[0] + state.q[1] * target[1] + state.q[2] * target[2] + state.q[3] * target[3],
  );
  assert.ok(1 - dot < 1e-5, 'settled cleanly to canonical upright seal orientation');

  // Upside-down reverse face [0, 1, 0, 0] rights smoothly to upright QUAT_COM [0, 0, 1, 0]
  let inverted = {
    ...createBearingState('com'),
    mode: 'spin',
    q: [0, 1, 0, 0],
    omega: [0.2, 0, 0],
    face: 'com',
    active: true,
  };
  for (let i = 0; i < 240 && inverted.active; i += 1) {
    inverted = stepBearingPhysics(inverted, 1 / 60);
  }
  assert.equal(inverted.active, false);
  assert.equal(inverted.face, 'com');
  assert.equal(quatToMatrix3d(inverted.q), quatToMatrix3d(QUAT_COM));

  // Quick-click flip transitions cleanly to opposite face
  let flip = {
    ...createBearingState('dev'),
    mode: 'flip',
    flipElapsed: 0,
    flipDuration: 0.68,
    flipStartQ: [...QUAT_DEV],
    flipTargetFace: 'com',
    active: true,
  };
  for (let i = 0; i < 60 && flip.active; i += 1) {
    flip = stepBearingPhysics(flip, 1 / 60);
  }
  assert.equal(flip.active, false);
  assert.equal(flip.face, 'com');
  assert.equal(quatToMatrix3d(flip.q), quatToMatrix3d(QUAT_COM));
});

test('mountSiteUI enforces reduced-motion medallion snap, pointercancel/multi-touch safety, drawer inert, and nav cleanup', () => {
  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      contains: (c) => set.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
    };
  }
  function makeEl(id = '', classes = []) {
    const listeners = new Map();
    const attrs = new Map();
    const captures = new Set();
    let focused = false;
    return {
      id,
      inert: false,
      dataset: {},
      classList: makeClassList(classes),
      style: {
        overflow: '',
        transform: '',
        setProperty(k, v) { this[k] = v; },
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch: (type, evt = {}) => {
        for (const fn of listeners.get(type) || []) fn({ type, preventDefault() {}, ...evt });
      },
      focus: () => { focused = true; },
      wasFocused: () => focused,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 320 }),
      setPointerCapture: (pid) => captures.add(pid),
      hasPointerCapture: (pid) => captures.has(pid),
      releasePointerCapture: (pid) => captures.delete(pid),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
  }

  function buildHarness({ reduced = false } = {}) {
    let nowMs = 100;
    const rafQueue = new Map();
    let nextRafId = 1;
    let totalRafRequests = 0;
    const winListeners = new Map();
    let ioCallback = null;

    const htmlEl = makeEl('html');
    const bodyEl = makeEl('body');
    const skipEl = makeEl('skip', ['skip']);
    const headerEl = makeEl('header', ['site-header']);
    const navToggle = makeEl('navToggle');
    const mainNav = makeEl('main-nav');
    const navLink = makeEl('navLink');
    navLink.setAttribute('href', '#perihelion-loop');
    mainNav.querySelectorAll = (sel) => (sel === 'a' ? [navLink] : []);

    const mainEl = makeEl('main');
    const footerEl = makeEl('footer');
    const sectionEl = makeEl('perihelion-loop');

    const medallion = makeEl('medallion');
    medallion.dataset.face = 'dev';
    const stage = makeEl('stage');
    const rotor = makeEl('rotor');
    medallion.querySelector = (sel) => ({
      '[data-medallion-stage]': stage,
      '[data-medallion-rotor]': rotor,
      '.medallion-rotor': rotor,
    }[sel] || null);

    const mediaListeners = [];
    const mql = {
      matches: reduced,
      addEventListener: (_t, fn) => mediaListeners.push(fn),
    };

    const win = {
      scrollY: 0,
      innerHeight: 900,
      innerWidth: 390,
      performance: { now: () => nowMs },
      matchMedia: () => mql,
      requestAnimationFrame: (fn) => {
        totalRafRequests += 1;
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame: (id) => rafQueue.delete(id),
      addEventListener: (type, fn) => {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      IntersectionObserver: class {
        constructor(cb) { ioCallback = cb; }
        observe() {}
      },
    };

    const doc = {
      defaultView: win,
      documentElement: { ...htmlEl, scrollHeight: 4000, classList: htmlEl.classList },
      body: bodyEl,
      getElementById: (id) => (id === 'perihelion-loop' ? sectionEl : null),
      querySelector: (sel) => ({
        '.site-header': headerEl,
        '[data-nav-toggle]': navToggle,
        '#main-nav': mainNav,
        'main': mainEl,
        'footer': footerEl,
        '.skip': skipEl,
        '[data-medallion]': medallion,
      }[sel] || null),
      querySelectorAll: (sel) => {
        if (sel === '.nav-list a[href^="#"], .contents nav a[href^="#"]') return [navLink];
        if (sel === '.nav-list a[href^="#"]') return [navLink];
        return [];
      },
    };

    mountSiteUI(doc);
    return {
      win, doc, mql, mediaListeners, winListeners, navToggle, mainNav, navLink,
      mainEl, footerEl, skipEl, bodyEl, sectionEl, medallion, stage, rotor,
      setNow: (v) => { nowMs = v; },
      advanceNow: (dt) => { nowMs += dt; },
      getRafCount: () => totalRafRequests,
      pendingRafs: () => rafQueue.size,
      flushRafFrame: (ts) => {
        const entries = [...rafQueue.entries()];
        rafQueue.clear();
        for (const [, fn] of entries) fn(ts);
      },
      triggerIO: (entries) => ioCallback?.(entries),
      dispatchWin: (type, evt = {}) => {
        for (const fn of winListeners.get(type) || []) fn({ preventDefault() {}, ...evt });
      },
    };
  }

  // 1. Reduced-motion snaps directly to QUAT_COM/QUAT_DEV without rAF spin
  const rm = buildHarness({ reduced: true });
  assert.equal(rm.doc.documentElement.classList.contains('motion-paused'), true);
  rm.stage.dispatch('keydown', { key: 'Enter' });
  assert.equal(rm.medallion.dataset.face, 'com');
  assert.equal(rm.medallion.dataset.spinning, 'false');
  assert.equal(rm.rotor.style.transform, quatToMatrix3d(QUAT_COM));
  assert.equal(rm.getRafCount(), 0);
  rm.stage.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(rm.medallion.dataset.spinning, 'false');
  assert.equal(rm.getRafCount(), 0);

  // 2. pointercancel zeroes ballistic velocity & multi-touch ignores 2nd finger
  const live = buildHarness({ reduced: false });
  live.stage.dispatch('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 50, clientY: 160 });
  live.stage.dispatch('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 160 });
  live.advanceNow(15);
  live.stage.dispatch('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 250, clientY: 160 });
  assert.equal(live.rotor.style.transform, quatToMatrix3d(QUAT_DEV), '2nd touch finger must be ignored');

  live.advanceNow(15);
  live.stage.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 160, clientY: 120 });
  live.advanceNow(15);
  live.stage.dispatch('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 260, clientY: 80 });
  live.advanceNow(5);
  live.stage.dispatch('pointercancel', { pointerId: 1, pointerType: 'touch', clientX: 260, clientY: 80 });
  let frames = 0;
  while (live.pendingRafs() > 0 && frames < 120) {
    live.advanceNow(16.7);
    live.flushRafFrame(100 + frames * 16.7);
    frames += 1;
  }
  assert.equal(live.medallion.dataset.spinning, 'false', `pointercancel must settle quickly without ballistic spin (took ${frames} frames)`);
  assert.ok(frames <= 60, `pointercancel settled in ${frames} frames`);

  // 3. Mobile drawer locks body scroll and inerts <main>/<footer>, restoring on Escape & resize
  live.navToggle.dispatch('click');
  assert.equal(live.mainNav.classList.contains('is-open'), true);
  assert.equal(live.bodyEl.style.overflow, 'hidden');
  assert.equal(live.mainEl.inert, true);
  assert.equal(live.footerEl.inert, true);
  assert.equal(live.skipEl.inert, true);
  live.dispatchWin('keydown', { key: 'Escape' });
  assert.equal(live.mainNav.classList.contains('is-open'), false);
  assert.equal(live.bodyEl.style.overflow, '');
  assert.equal(live.mainEl.inert, false);
  assert.equal(live.footerEl.inert, false);
  assert.equal(live.navToggle.wasFocused(), true);

  live.navToggle.dispatch('click');
  assert.equal(live.mainEl.inert, true);
  live.win.innerWidth = 1280;
  live.dispatchWin('resize');
  assert.equal(live.mainNav.classList.contains('is-open'), false);
  assert.equal(live.mainEl.inert, false);
  assert.equal(live.bodyEl.style.overflow, '');

  // 4. Nav active state clears when scrolled back above sections
  live.triggerIO([{ target: live.sectionEl, isIntersecting: true }]);
  assert.equal(live.navLink.classList.contains('is-active'), true);
  live.triggerIO([{ target: live.sectionEl, isIntersecting: false }]);
  assert.equal(live.navLink.classList.contains('is-active'), false);
});
