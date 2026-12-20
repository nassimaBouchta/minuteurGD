// The setup screen (SPEC.md "Screens", Admin 1), also used as the settings
// panel during the round. It holds nothing private: the room may see it.
import type { DebateConfig, Language, RejectionReason, SettingsLocks, TeamSide, TimeMode } from "@debate-timer/core";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button, Field, FieldError, isolate, Reason, Select, TextInput } from "../components/ui.tsx";
import { fillText, LANGUAGES, useT } from "../i18n/index.tsx";
import { checkForm, LENGTH_FIELDS, POSITIONS, SIDES, TIMING_FIELDS, withLength, withPool, withRoundLocks } from "./setupModel.ts";
import type { FieldError as FieldErrorValue, FieldId, SetupForm, TeamForm } from "./setupModel.ts";

const TIME_MODES: readonly TimeMode[] = ["individual", "interactive"];

export interface SetupFormProps {
  mode: "create" | "edit";
  initial: SetupForm;
  /** While the round runs: its config, and the fields the authority would reject a change to. */
  running?: { config: DebateConfig; locks: SettingsLocks };
  /** Create mode: the screen switches language as the admin picks one. */
  onLanguageChange?: (language: Language) => void;
  /** Sends the config; returns the rejection, if any. */
  onSubmit: (config: DebateConfig) => RejectionReason | null;
  onCancel?: () => void;
}

export function SetupFormView({ mode, initial, running, onLanguageChange, onSubmit, onCancel }: SetupFormProps) {
  const locks = running?.locks;
  const t = useT();
  const id = useId();
  const [form, setForm] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const [rejection, setRejection] = useState<RejectionReason | null>(null);
  const { config, errors } = checkForm(form, running);
  // What the fields show: locked ones hold the round's value, which is also what Save sends.
  const shown = withRoundLocks(form, running);
  const interactive = shown.timeMode === "interactive";

  const errorText = (error: FieldErrorValue | undefined): ReactNode =>
    error === undefined ? undefined : error.key === "poolAbove" ? fillText(t.setup.error.poolAbove, { time: error.time }) : t.setup.error[error.key];
  const errorOf = (field: FieldId) => (showErrors ? errorText(errors[field]) : undefined);
  const invalid = (field: FieldId) => showErrors && errors[field] !== undefined;
  const fieldId = (field: string) => `${id}-${field}`;

  const update = (change: (draft: SetupForm) => SetupForm) => {
    setRejection(null);
    setForm(change);
  };
  const updateTeam = (side: TeamSide, change: Partial<TeamForm>) =>
    update((f) => ({ ...f, teams: { ...f.teams, [side]: { ...f.teams[side], ...change } } }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setShowErrors(true);
    if (config === null) {
      // Every field is fine but core still refuses the config: say so rather than do nothing.
      if (Object.keys(errors).length === 0) setRejection("INVALID_COMMAND");
      return;
    }
    setRejection(onSubmit(config));
  };

  return (
    <form onSubmit={submit} noValidate className="@container mx-auto flex max-w-5xl flex-col gap-8 p-6">
      <h1 className="text-3xl font-bold">{mode === "create" ? t.setup.newRound : t.setup.settings}</h1>

      <div className="max-w-xs">
          <Field label={t.setup.language} htmlFor={fieldId("language")}>
            <Select
              id={fieldId("language")}
              value={form.language}
              onChange={(e) => {
                const language = e.target.value as Language;
                update((f) => ({ ...f, language }));
                onLanguageChange?.(language);
              }}
            >
              {LANGUAGES.map((language) => (
                <option key={language} value={language} lang={language}>
                  {t.languageName[language]}
                </option>
              ))}
            </Select>
          </Field>
      </div>

      <Section title={t.setup.teams}>
        <div className="grid gap-6 @2xl:grid-cols-2">
          {SIDES.map((side) => {
            const team = shown.teams[side];
            const replyLocked = locks?.speakers[`${side}-reply`] ?? false;
            return (
              <fieldset key={side} className="flex flex-col gap-3 rounded-xl border-2 border-ink p-4">
                <legend className="px-2 text-lg font-bold">{t.side[side]}</legend>
                <Field label={t.setup.teamName} htmlFor={fieldId(`${side}-name`)} error={errorOf(`teams.${side}.name`)}>
                  <TextInput
                    id={fieldId(`${side}-name`)}
                    value={team.name}
                    invalid={invalid(`teams.${side}.name`)}
                    onChange={(e) => updateTeam(side, { name: e.target.value })}
                  />
                </Field>
                {POSITIONS.map((position) => (
                  <Field
                    key={position}
                    label={t.position[position]}
                    htmlFor={fieldId(`${side}-${position}`)}
                    error={errorOf(`teams.${side}.speaker${position}`)}
                  >
                    <TextInput
                      id={fieldId(`${side}-${position}`)}
                      value={team.speakers[position - 1]}
                      invalid={invalid(`teams.${side}.speaker${position}`)}
                      onChange={(e) => {
                        const speakers = [...team.speakers] as TeamForm["speakers"];
                        speakers[position - 1] = e.target.value;
                        updateTeam(side, { speakers });
                      }}
                    />
                  </Field>
                ))}
                <Field
                  label={t.setup.replySpeaker}
                  htmlFor={fieldId(`${side}-reply`)}
                  note={replyLocked ? t.setup.locked.speaker : undefined}
                >
                  <Select
                    id={fieldId(`${side}-reply`)}
                    value={team.replySpeaker}
                    disabled={replyLocked}
                    onChange={(e) => updateTeam(side, { replySpeaker: Number(e.target.value) === 2 ? 2 : 1 })}
                  >
                    {([1, 2] as const).map((position) => (
                      <option key={position} value={position}>
                        {team.speakers[position - 1]?.trim()
                          ? `${t.position[position]} · ${isolate(team.speakers[position - 1]!.trim())}`
                          : t.position[position]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </fieldset>
            );
          })}
        </div>
      </Section>

      <Section title={t.setup.timing}>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{t.setup.timeMode}</legend>
          <div className="flex flex-wrap gap-3">
            {TIME_MODES.map((timeMode) => (
              <label
                key={timeMode}
                className={`flex max-w-sm flex-1 cursor-pointer gap-3 rounded-xl border-2 border-ink p-3 has-[:checked]:bg-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40`}
              >
                <input
                  type="radio"
                  name={fieldId("timeMode")}
                  value={timeMode}
                  checked={shown.timeMode === timeMode}
                  disabled={locks?.timeMode ?? false}
                  onChange={() => update((f) => ({ ...f, timeMode }))}
                  className="mt-1 accent-ink"
                />
                <span className="flex flex-col">
                  <span className="font-semibold">{t.setup.timeModeName[timeMode]}</span>
                  <span className="text-sm">{t.setup.timeModeHint[timeMode]}</span>
                </span>
              </label>
            ))}
          </div>
          {locks?.timeMode && <Reason>{t.setup.locked.timeMode}</Reason>}
        </fieldset>

        <div className="grid gap-4 @md:grid-cols-2">
          {LENGTH_FIELDS.map((field) => (
            <Field key={field} label={t.setup[field]} htmlFor={fieldId(field)} error={errorOf(field)}>
              <TextInput
                id={fieldId(field)}
                dir="ltr"
                inputMode="numeric"
                className="max-w-40 tabular-nums"
                value={form[field]}
                invalid={invalid(field)}
                onChange={(e) => update((f) => withLength(f, field, e.target.value))}
              />
            </Field>
          ))}
        </div>

        {interactive && (
          <div className="grid gap-4 @md:grid-cols-2">
            <p className="text-sm @md:col-span-2">{mode === "create" ? t.setup.poolFollows : t.setup.poolsFixed}</p>
            {SIDES.map((side) => {
              const locked = locks?.pools[side] ?? false;
              return (
                <Field
                  key={side}
                  label={fillText(t.setup.poolOf, { team: t.side[side] })}
                  htmlFor={fieldId(`pool-${side}`)}
                  error={errorOf(`pools.${side}`)}
                  note={locked ? t.setup.locked.pool : undefined}
                >
                  <TextInput
                    id={fieldId(`pool-${side}`)}
                    dir="ltr"
                    inputMode="numeric"
                    className="max-w-40 tabular-nums"
                    value={shown.pools[side]}
                    disabled={locked}
                    invalid={invalid(`pools.${side}`)}
                    onChange={(e) => update((f) => withPool(f, side, e.target.value))}
                  />
                </Field>
              );
            })}
          </div>
        )}

        <div className="grid gap-4 @md:grid-cols-2 @3xl:grid-cols-4">
          {TIMING_FIELDS.map((field) => (
            <Field key={field} label={t.setup[field]} htmlFor={fieldId(field)} error={errorOf(field)}>
              <span className="flex items-center gap-2">
                <TextInput
                  id={fieldId(field)}
                  dir="ltr"
                  inputMode="numeric"
                  className="max-w-24 tabular-nums"
                  value={form[field]}
                  invalid={invalid(field)}
                  onChange={(e) => update((f) => ({ ...f, [field]: e.target.value }))}
                />
                <span>{t.setup.secondsUnit}</span>
              </span>
            </Field>
          ))}
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="primary" size="lg">
          {mode === "create" ? t.setup.create : t.setup.save}
        </Button>
        {onCancel !== undefined && (
          <Button size="lg" onClick={onCancel}>
            {t.setup.cancel}
          </Button>
        )}
        {rejection !== null && <FieldError>{t.rejection[rejection]}</FieldError>}
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="border-b-2 border-ink pb-1 text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}
