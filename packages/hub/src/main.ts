// Runs the hub on its own (without the desktop app): pnpm --filter @game-learning/hub start -- --pack <dir>
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_PORT } from '@game-learning/protocol/discovery';
import { createHub } from './create.ts';
import { loadSettings } from './settings.ts';

const { values } = parseArgs({
  allowPositionals: true,
  options: {
    pack: { type: 'string' },
    port: { type: 'string', default: String(DEFAULT_PORT) },
    cooldown: { type: 'string' },
  },
});
if (!values.pack) {
  console.error('Usage: gl-hub --pack <content pack folder> [--port 47474] [--cooldown <seconds>]');
  process.exit(2);
}

const log = (message: string) => console.log(`[${new Date().toLocaleTimeString()}] ${message}`);
// Command-line flags win over settings.json.
const settings = loadSettings(undefined, log);
const running = await createHub({
  // pnpm runs scripts inside the package folder; resolve the path from where the user typed it.
  packDir: resolve(process.env.INIT_CWD ?? process.cwd(), values.pack),
  port: Number(values.port),
  cooldownSeconds:
    values.cooldown === undefined ? settings.cooldownSeconds : Number(values.cooldown),
  currencyReward: settings.currencyReward,
  rewardsInGame: settings.rewardsInGame,
  companionPowers: settings.companionPowers,
  pacing: {
    waitForCalm: settings.waitForCalm,
    calmMaxWaitSeconds: settings.calmMaxWaitSeconds,
    calmFallback: settings.calmFallback,
    maxQuestionsPerHour: settings.maxQuestionsPerHour,
    backOffOnSkip: settings.backOffOnSkip,
  },
  knowledgeBonus: settings.knowledgeBonus,
  momentRewards: {
    onDeath: settings.rewardOnDeath,
    beforeBoss: settings.rewardBeforeBoss,
    atBench: settings.rewardAtBench,
    streakLifeblood: settings.rewardStreakLifeblood,
    lifebloodMasks: settings.lifebloodMasks,
  },
  log,
});
log(`hub: studying "${running.manifest.title}" (${running.questions} questions)`);

const shutdown = async () => {
  await running.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
