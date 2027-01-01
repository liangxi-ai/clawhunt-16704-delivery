// Dataset builder: the one command that regenerates the shipped trajectories.
//
//   node tools/build_dataset.mjs
//
// Produces dataset/manifest.json + dataset/sessions/<id>.json for two player
// personas across the whole campaign:
//   - "mira"  the competent player (smart bot, occasional slip) → wins
//   - "juno"  the first-time player (casual bot) → mixes wins and near misses
// plus a deterministic "regression" bot on every level for CI.
//
// Every trajectory is self-contained: it records the scene, the exact decision
// schedule and the per-tick frames. tests/dataset.test.mjs re-derives every
// frame from the scene + decisions and asserts it matches, which is the
// machine-checkable proof that screen · input · result align.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buildCampaign } from '../src/sim/campaign.js';
import { recordSession } from '../src/sim/capture.js';
import { makeSmartBot, makeCasualBot } from '../src/sim/bot.js';
import { hashString } from '../src/sim/rng.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'dataset');
const SESS = resolve(OUT, 'sessions');

// Build metadata is a fixed, hand-maintained constant so the dataset is
// reproducible without relying on git in the clean-checkout CI environment. The
// content hash lets a reviewer prove which exact build a session came from.
const BUILD = {
  version: '1.0.0',
  channel: 'release',
  builtAt: '2027-01-01T00:00:00Z',
  engine: 'tidewisp-engine-1',
  contentHash: '', // filled below from provenance
};

// A deterministic "persona" table: how each player behaves on each level.
// This is the "decision schedule" metadata that makes trajectories legible.
// Wrap a policy so the player "gives up" after `budget` rotations with no win.
// This is what produces realistic `abandon` trajectories — a first-timer who
// runs out of patience on a hard board — instead of every run ending in a win.
function withPatience(policy, budget) {
  let used = 0;
  return (engine) => {
    if (engine.turns >= budget) return null; // give up → session records 'abandon'
    used++;
    return policy(engine);
  };
}

const PERSONAS = [
  { id: 'mira', label: '老练玩家 / competent', makePolicy: (seed) => makeSmartBot({ seed, slip: 0.12 }), defaultMode: 'human-like' },
  { id: 'juno', label: '初次玩家 / first-time', makePolicy: (seed) => makeCasualBot({ seed, explore: 0.4 }), defaultMode: 'human-like' },
  // A player who loses patience on the harder boards (limited rotate budget).
  { id: 'noah', label: '易放弃玩家 / impatient', makePolicy: (seed, level) => withPatience(makeCasualBot({ seed, explore: 0.5 }), level.par + 2), defaultMode: 'human-like' },
  { id: 'regress', label: '回归机器人 / regression bot', makePolicy: (seed) => makeSmartBot({ seed, slip: 0 }), defaultMode: 'bot' },
];

function main() {
  // Fresh output each run.
  try {
    rmSync(SESS, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  mkdirSync(SESS, { recursive: true });

  const doc = JSON.parse(readFileSync(resolve(ROOT, 'data/levels.json'), 'utf8'));
  const campaign = buildCampaign(doc);
  const contentHash = hashString(campaign.map((l) => l.fingerprint || l.id).join('|'));
  BUILD.contentHash = contentHash;

  const sessions = [];
  let n = 0;
  for (const persona of PERSONAS) {
    for (const level of campaign) {
      n++;
      // Deterministic engine seed per (persona, level) so the dataset is stable.
      const seed = (hashString(`${persona.id}:${level.id}`) >>> 0) % 100000;
      const traj = recordSession({
        level,
        policy: persona.makePolicy(seed + 1, level),
        seed,
        maxTicks: Math.max(900, level.mirrors.length * 40 + 120),
        meta: {
          id: `${persona.id}-${level.id}`,
          buildVersion: BUILD.version,
          build: { ...BUILD },
          player: persona.id,
          mode: persona.defaultMode,
        },
      });
      traj.session.personaLabel = persona.label;
      // Record which build actually produced this file for provenance.
      traj.build = { ...BUILD };
      traj.scene.fingerprint = level.fingerprint;
      const file = `${traj.session.id}.json`;
      writeFileSync(resolve(SESS, file), JSON.stringify(traj) + '\n');
      sessions.push({
        id: traj.session.id,
        file: `sessions/${file}`,
        scene: level.id,
        sceneName: level.name,
        chapter: level.chapter,
        player: persona.id,
        mode: persona.defaultMode,
        seed: traj.session.seed,
        build: BUILD.version,
        outcome: traj.result.outcome,
        rotations: traj.result.rotations,
        par: traj.result.par,
        stars: traj.result.stars,
        ticks: traj.clock.ticks,
        frames: traj.frames.length,
        finalScore: traj.result.finalScore,
        lit: traj.result.lit,
        wisps: traj.result.wisps,
        fingerprint: traj.scene.fingerprint,
      });
    }
  }

  // Summary statistics, including how many levels each persona clears.
  const byPersona = {};
  for (const s of sessions) {
    byPersona[s.player] ||= { runs: 0, wins: 0, threeStar: 0 };
    byPersona[s.player].runs++;
    if (s.outcome === 'win') byPersona[s.player].wins++;
    if (s.stars === 3) byPersona[s.player].threeStar++;
  }

  const manifest = {
    schema: 'tidewisp.manifest/1',
    generatedBy: 'tools/build_dataset.mjs',
    build: BUILD,
    campaignSize: campaign.length,
    personas: PERSONAS.map((p) => ({ id: p.id, label: p.label, mode: p.defaultMode })),
    counts: { sessions: sessions.length, scenes: campaign.length, personas: PERSONAS.length },
    byPersona,
    scenes: campaign.map((l) => ({
      id: l.id,
      name: l.name,
      chapter: l.chapter,
      difficulty: l.difficulty,
      slots: l.mirrors.length,
      par: l.par,
      fingerprint: l.fingerprint,
    })),
    sessions,
  };
  writeFileSync(resolve(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`wrote ${sessions.length} sessions across ${campaign.length} scenes → dataset/`);
  for (const [pid, st] of Object.entries(byPersona)) {
    console.log(`  ${pid}: ${st.wins}/${st.runs} wins, ${st.threeStar} three-star`);
  }
}

main();
