// The setup screen (SPEC.md "Screens", Admin 1), also used as the settings
// panel during the round. It holds nothing private: the room may see it.
import { SLOT_IDS } from "@debate-timer/core";
import type { DebateConfig, Language, RejectionReason, SettingsLocks, TeamSide, TimeMode } from "@debate-timer/core";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Name } from "../components/Name.tsx";
import { Button, Field, FieldError, isolate, Reason, Select, TextInput } from "../components/ui.tsx";
import { fillText, LANGUAGES, useT } from "../i18n/index.tsx";
import type { SlotId } from "../i18n/index.tsx";
import { checkForm, POSITIONS, SIDES, SLOT_SPEAKER, slotSpeakerName, TIMING_FIELDS } from "./setupModel.ts";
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
  const interactive = form.timeMode === "interactive";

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
  const updateSpeech = (slotId: SlotId, change: Partial<SetupForm["speeches"][SlotId]>) =>
    update((f) => ({ ...f, speeches: { ...f.speeches, [slotId]: { ...f.speeches[slotId], ...change } } }));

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
            const team = form.teams[side];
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
                  checked={form.timeMode === timeMode}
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

        {interactive && (
          <div className="grid gap-4 @md:grid-cols-2">
            {SIDES.map((side) => {
              const locked = locks?.pools[side] ?? false;
              return (
                <Field
                  key={side}
                  label={fillText(t.setup.poolOf, { team: t.side[side] })}
                  htmlFor={fieldId(`pool-${side}`)}
                  error={errorOf(`pools.${side}`)}
                  note={locked ? t.setup.locked.pool : t.setup.durationHint}
                >
                  <TextInput
                    id={fieldId(`pool-${side}`)}
                    dir="ltr"
                    inputMode="numeric"
                    className="max-w-40 tabular-nums"
                    value={form.pools[side]}
                    disabled={locked}
                    invalid={invalid(`pools.${side}`)}
                    onChange={(e) => update((f) => ({ ...f, pools: { ...f.pools, [side]: e.target.value } }))}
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

      <Section title={t.setup.speeches}>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b-2 border-ink text-start text-sm">
              <th className="py-2 text-start">{t.setup.speech}</th>
              <th className="py-2 text-start">{t.setup.speaker}</th>
              {!interactive && <th className="py-2 text-start">{t.setup.length}</th>}
              <th className="py-2 text-start">{t.setup.pois}</th>
            </tr>
          </thead>
          <tbody>
            {SLOT_IDS.map((slotId) => {
              const speech = form.speeches[slotId];
              const speaker = slotSpeakerName(form, slotId).trim();
              const lengthError = errorOf(`speeches.${slotId}.length`);
              return (
                <tr key={slotId} className="border-b border-ink/30 align-top">
                  <td className="py-2 pe-3 font-semibold">{t.slot[slotId]}</td>
                  <td className="py-2 pe-3">{speaker === "" ? t.side[SLOT_SPEAKER[slotId].side] : <Name>{speaker}</Name>}</td>
                  {!interactive && (
                    <td className="py-2 pe-3">
                      <span className="flex flex-col gap-1">
                        <TextInput
                          aria-label={`${t.setup.length} · ${t.slot[slotId]}`}
                          dir="ltr"
                          inputMode="numeric"
                          className="max-w-28 tabular-nums"
                          value={speech.length}
                          invalid={invalid(`speeches.${slotId}.length`)}
                          onChange={(e) => updateSpeech(slotId, { length: e.target.value })}
                        />
                        {lengthError !== undefined && <FieldError>{lengthError}</FieldError>}
                      </span>
                    </td>
                  )}
                  <td className="py-2">
                    <input
                      type="checkbox"
                      aria-label={`${t.setup.pois} · ${t.slot[slotId]}`}
                      checked={speech.poiAllowed}
                      onChange={(e) => updateSpeech(slotId, { poiAllowed: e.target.checked })}
                      className="size-5 accent-ink"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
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
