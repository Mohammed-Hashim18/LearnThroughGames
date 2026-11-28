import { LOCALES } from '@game-learning/locales';
import { Lock } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { SettingsBridge, SettingsData } from '../../shared/settings-bridge.ts';

declare global {
  interface Window {
    gameLearningSettings: SettingsBridge;
  }
}

const api = window.gameLearningSettings;

type Lang = 'ar' | 'en';

/**
 * Which group each known setting is shown in (the labels are in the locale files,
 * settings.fields). The form itself comes from the schema: a new setting shows up under "More"
 * with its name even before anyone writes a label for it.
 */
const FIELD_GROUP: Record<string, string> = {
  preset: 'play',
  dailyGoal: 'play',
  showWindowOnStart: 'play',
  autoUpdate: 'play',
  answerSeconds: 'play',
  hints: 'play',
  askOnDeath: 'when',
  askAtBench: 'when',
  askOnNewArea: 'when',
  askBeforeBoss: 'when',
  askEveryMinutes: 'when',
  cooldownSeconds: 'when',
  warmUpQuestions: 'when',
  lessonAtBench: 'when',
  currencyReward: 'rewards',
  rewardsInGame: 'rewards',
  companionPowers: 'rewards',
  knowledgeBonus: 'rewards',
  studyBreakEveryMinutes: 'break',
  studyBreakUnlock: 'break',
  studyBreakAmount: 'break',
  studyBreakSkippable: 'break',
  questionScreen: 'screen',
  voice: 'screen',
  companion: 'screen',
  companionInGame: 'screen',
  companionPlace: 'screen',
  sounds: 'screen',
  soundVolume: 'screen',
  xpBadge: 'screen',
  textScale: 'screen',
  highContrast: 'screen',
  readableFont: 'screen',
  reduceMotion: 'screen',
  feedbackSeconds: 'screen',
  npcFacts: 'screen',
  factsOnLoading: 'screen',
  packDir: 'pack',
  uiLanguage: 'screen',
  voiceAnswers: 'voice',
  voiceModel: 'voice',
  voiceHotkey: 'voice',
  raceName: 'race',
  joinRacesAllowed: 'race',
  raceGoal: 'race',
  raceTimeLimitMinutes: 'race',
  raceHandSize: 'race',
  raceSabotages: 'race',
  raceSabotageCooldownSeconds: 'race',
  raceTargetCooldownSeconds: 'race',
  raceDefend: 'race',
  raceDefendSeconds: 'race',
  raceCatchUp: 'race',
  raceAskEverySeconds: 'race',
  raceLanPort: 'race',
  raceLanAllowAny: 'race',
  raceRelayUrl: 'race',
};

// Voice answers are experimental (slow, strict about words): last, after everything else.
const GROUP_ORDER = ['play', 'when', 'break', 'rewards', 'screen', 'pack', 'race', 'more', 'voice'];

/** Player-facing text, from @game-learning/locales. */
const TEXT = { ar: LOCALES.ar.settings, en: LOCALES.en.settings };
const lookup = (table: object, key: string): string | undefined =>
  (table as Record<string, string>)[key];

export function SettingsApp() {
  const [data, setData] = useState<SettingsData | undefined>();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [newName, setNewName] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [lock, setLock] = useState<{ locked: boolean; hasPin: boolean; language: string }>();
  const [pin, setPin] = useState('');
  const [wrongPin, setWrongPin] = useState(false);
  /** '' = all games; otherwise the game whose own settings are shown. */
  const [scope, setScope] = useState('');

  const loadAll = (game = scope) =>
    api.load(game || undefined).then((d) => {
      setData(d);
      setValues(d.effective);
      setChanged(new Set());
    });

  useEffect(() => {
    void api.status().then((s) => {
      setLock(s);
      if (!s.locked) {
        void api.load().then((d) => {
          setData(d);
          setValues(d.effective);
        });
      }
    });
  }, []);

  const lang: Lang = data?.language.startsWith('ar') ? 'ar' : 'en';
  const text = TEXT[lang];

  const grouped = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const key of Object.keys(data?.schema.properties ?? {})) {
      if (key === 'preset' || key === 'games') continue; // template picker; game picker
      const group = FIELD_GROUP[key] ?? 'more';
      groups.set(group, [...(groups.get(group) ?? []), key]);
    }
    return GROUP_ORDER.filter((g) => groups.has(g)).map((g) => [g, groups.get(g) ?? []] as const);
  }, [data]);

  if (lock?.locked) {
    const l: Lang = lock.language.startsWith('ar') ? 'ar' : 'en';
    return (
      <main dir={l === 'ar' ? 'rtl' : 'ltr'} lang={l}>
        <h1>
          <Lock size="1em" aria-hidden className="icon" /> {TEXT[l].title}
        </h1>
        <p className="note">{TEXT[l].locked}</p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void api.unlock(pin).then((ok) => {
              setWrongPin(!ok);
              setPin('');
              if (ok) {
                setLock({ ...lock, locked: false });
                void loadAll();
              }
            });
          }}
        >
          <input
            type="password"
            inputMode="numeric"
            aria-label="PIN"
            value={pin}
            maxLength={8}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
          <button type="submit" className="primary">
            {TEXT[l].unlock}
          </button>
          {wrongPin && <span className="changed">{TEXT[l].wrongPin}</span>}
        </form>
      </main>
    );
  }
  if (!data) return null;
  const activeName = data.profiles.profiles.find((p) => p.id === data.profiles.active)?.name ?? '';

  const set = (key: string, value: unknown) => {
    setValues((v) => ({ ...v, [key]: value }));
    setChanged((c) => new Set(c).add(key));
  };

  // Every setting some template decides.
  const templateKeys = [...new Set(Object.values(data.presets).flatMap((p) => Object.keys(p)))];

  const save = () => {
    const toSave = Object.fromEntries([...changed].map((k) => [k, values[k]]));
    // A new template: forget old values it decides, unless the player changed them just now.
    const remove = changed.has('preset') ? templateKeys.filter((k) => !changed.has(k)) : [];
    void api.save(toSave, remove, scope || undefined);
  };

  // Show what the chosen template will give (defaults for what it does not decide).
  const chooseTemplate = (id: string, from: SettingsData = data) => {
    const keys = [...new Set(Object.values(from.presets).flatMap((p) => Object.keys(p)))];
    const defaults = Object.fromEntries(keys.map((k) => [k, from.schema.properties[k]?.default]));
    setValues((v) => ({ ...v, ...defaults, ...(from.presets[id] ?? {}), preset: id }));
    setChanged(new Set(['preset']));
  };

  const reload = (select?: string) =>
    api.load(scope || undefined).then((d) => {
      setData(d);
      if (select) chooseTemplate(select, d);
    });

  // Remove the values presets control from the file, so the chosen preset decides them.
  const resetToPreset = () => {
    if (scope) {
      void api.clearGame(scope);
      return;
    }
    const controlled = [...new Set(Object.values(data.presets).flatMap((p) => Object.keys(p)))];
    void api.save({ preset: values.preset }, controlled);
  };

  const preset = data.presets[String(values.preset)] ?? {};
  const current = data.templates.find((t) => t.id === values.preset);

  return (
    <main dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <h1>{text.title}</h1>

      <section>
        <h2>{text.profile}</h2>
        <p className="note">{text.profileNote}</p>
        <div className="row">
          <select
            value={data.profiles.active}
            onChange={(e) => void api.switchProfile(e.target.value)}
          >
            {data.profiles.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            value={newName}
            placeholder={text.namePlaceholder}
            maxLength={40}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button
            type="button"
            disabled={!newName.trim()}
            onClick={() => void api.createProfile(newName)}
          >
            {text.newProfile}
          </button>
          <button
            type="button"
            disabled={!newName.trim() || newName.trim() === activeName}
            onClick={() =>
              void api
                .renameProfile(data.profiles.active, newName)
                .then(() => api.load().then(setData))
            }
          >
            {text.rename}
          </button>
        </div>
      </section>

      {data.games.length > 0 && (
        <section>
          <h2>{text.scope}</h2>
          <div className="row">
            <select
              aria-label={text.scope}
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                void loadAll(e.target.value);
              }}
            >
              <option value="">{text.allGames}</option>
              {data.games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          {scope && <p className="note">{text.gameNote}</p>}
        </section>
      )}

      <section>
        <h2>{text.template}</h2>
        <p className="note">{text.templateNote}</p>
        <div className="row">
          <select
            aria-label={text.template}
            value={String(values.preset ?? '')}
            onChange={(e) => chooseTemplate(e.target.value)}
          >
            {data.templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.own ? `${t.name} (${text.mine})` : t.name}
              </option>
            ))}
          </select>
          {current?.own && (
            <button type="button" onClick={() => void api.exportTemplate(current.id)}>
              {text.export}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void api.importTemplate().then((id) => {
                if (id) void reload(id);
              })
            }
          >
            {text.import}
          </button>
        </div>
        {current?.description && <p className="note">{current.description}</p>}
        <div className="row">
          <input
            value={templateName}
            placeholder={text.templateName}
            maxLength={60}
            onChange={(e) => setTemplateName(e.target.value)}
          />
          <button
            type="button"
            disabled={!templateName.trim()}
            onClick={() =>
              void api.saveTemplate(templateName, values).then((id) => {
                setTemplateName('');
                void reload(id);
              })
            }
          >
            {text.saveMine}
          </button>
        </div>
      </section>

      {grouped.map(([group, keys]) => (
        <section key={group}>
          <h2>{lookup(text.groups, group)}</h2>
          {keys.map((key) => (
            <Field
              key={key}
              name={key}
              label={lookup(text.fields, key) ?? key}
              schema={data.schema.properties[key] ?? {}}
              value={values[key]}
              lang={lang}
              fromPreset={key in preset && !(key in data.written) && !changed.has(key)}
              presetNote={text.fromPreset}
              chooseLabel={text.choose}
              onChange={(v) => set(key, v)}
            />
          ))}
        </section>
      ))}

      <section>
        <h2>
          <Lock size="1em" aria-hidden className="icon" /> {text.lock}
        </h2>
        <p className="note">{text.lockNote}</p>
        {lock?.hasPin ? (
          <button type="button" onClick={() => void api.clearPin()}>
            {text.clearPin}
          </button>
        ) : (
          <div className="row">
            <input
              type="password"
              inputMode="numeric"
              aria-label="PIN"
              value={pin}
              maxLength={8}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
            <button type="button" disabled={pin.length < 4} onClick={() => void api.setPin(pin)}>
              {text.setPin}
            </button>
          </div>
        )}
      </section>

      <footer>
        {changed.size > 0 && <span className="changed">{text.changed}</span>}
        <button type="button" className="secondary" onClick={resetToPreset}>
          {scope ? text.clearGame : text.reset}
        </button>
        <button type="button" className="primary" disabled={changed.size === 0} onClick={save}>
          {text.save}
        </button>
      </footer>
    </main>
  );
}

function Field(props: {
  name: string;
  label: string;
  schema: SettingsData['schema']['properties'][string];
  value: unknown;
  lang: Lang;
  fromPreset: boolean;
  presetNote: string;
  chooseLabel: string;
  onChange: (value: unknown) => void;
}) {
  const { schema, value, lang } = props;
  const id = `field-${props.name}`;
  let control: React.ReactNode;
  if (schema.enum) {
    control = (
      <select id={id} value={String(value ?? '')} onChange={(e) => props.onChange(e.target.value)}>
        {schema.enum.map((option) => (
          <option key={option} value={option}>
            {lookup(TEXT[lang].options, option) ?? option}
          </option>
        ))}
      </select>
    );
  } else if (schema.type === 'boolean') {
    control = (
      <input
        id={id}
        type="checkbox"
        checked={value === true}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    );
  } else if (schema.type === 'number' || schema.type === 'integer') {
    control = (
      <input
        id={id}
        type="number"
        value={typeof value === 'number' ? value : ''}
        min={schema.minimum}
        max={schema.maximum}
        step={schema.type === 'integer' ? 1 : 'any'}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n)) props.onChange(n);
        }}
      />
    );
  } else {
    control = (
      <span className="row">
        <input
          id={id}
          type="text"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => props.onChange(e.target.value)}
        />
        {props.name === 'packDir' && (
          <button
            type="button"
            onClick={() =>
              void api.choosePack().then((dir) => {
                if (dir) props.onChange(dir);
              })
            }
          >
            {props.chooseLabel}
          </button>
        )}
      </span>
    );
  }
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {props.label}
        {props.fromPreset && <small> · {props.presetNote}</small>}
      </label>
      {control}
    </div>
  );
}
