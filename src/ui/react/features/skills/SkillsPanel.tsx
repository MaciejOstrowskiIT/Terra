import { useSyncExternalStore, useState, type ReactNode } from "react";
import type { SkillsStore } from "./SkillsStore";

interface SkillsPanelProps {
  store: SkillsStore;
  onClose?: () => void;
  extra?: ReactNode;
  onGrantXP?: (skill: string) => void;
}

export function SkillsPanel({
  store,
  onClose,
  extra,
  onGrantXP,
}: SkillsPanelProps) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);

  const [selectedSkill, setSelectedSkill] = useState("terra:woodcutting");

  const selected = snapshot.skills.find((skill) => skill.id === selectedSkill);

  return (
    <section
      className="relative w-full max-w-5xl min-w-0 rounded-xl border border-white/15 bg-slate-950/95 p-6 text-white shadow-2xl"
      style={{
        width: "min(1024px, calc(100vw - 32px))",
        maxWidth: "1024px",
        boxSizing: "border-box",
      }}
    >
      <header className="mb-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close skills"
          className="absolute right-5 top-5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/20"
        >
          ✕
        </button>
        <span className="text-xs uppercase tracking-widest text-emerald-400">
          Terra / Your Journey
        </span>

        <h1 className="mt-2 text-3xl font-bold">Practice. Adapt. Survive.</h1>

        <p className="mt-2 text-sm text-slate-400">
          Level {snapshot.characterLevel} / 50 · {snapshot.perkPoints} perk
          points
        </p>
      </header>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="grid max-h-[60vh] gap-3 overflow-y-auto">
          {snapshot.skills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              onClick={() => setSelectedSkill(skill.id)}
              className={`rounded-lg border p-4 text-left transition-colors ${
                selectedSkill === skill.id
                  ? "border-emerald-500 bg-emerald-950/50"
                  : "border-white/10 bg-white/5 hover:bg-white/10"
              }`}
            >
              <div className="mb-3 flex justify-between">
                <span className="font-medium">{skill.name}</span>
                <span className="text-emerald-400">Lv {skill.level}</span>
              </div>

              <div className="h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{
                    width: `${Math.min(100, Math.max(0, skill.progress * 100))}%`,
                  }}
                />
              </div>

              <p className="mt-2 text-xs text-slate-400">
                {skill.level === 100
                  ? "Mastered"
                  : `${skill.xpCurrent} / ${skill.xpRequired} XP`}
              </p>
            </button>
          ))}
        </div>

        <div className="rounded-lg border border-white/10 bg-white/5 p-5">
          <h2 className="text-xl font-semibold">
            {selected?.name ?? "Select a skill"}
          </h2>

          <p className="mt-3 text-sm text-slate-400">{selected?.description}</p>

          <h3 className="mt-8 text-xs font-semibold uppercase tracking-widest text-emerald-400">
            Perk Tree
          </h3>

          <div className="mt-4 max-h-[40vh] space-y-3 overflow-y-auto">
            {snapshot.perks
              .filter((perk) => perk.skillId === selectedSkill)
              .map((perk) => (
                <article
                  key={perk.id}
                  className="rounded-lg border border-white/10 bg-slate-900/70 p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-semibold">{perk.name}</h4>
                    <span className="text-sm text-emerald-400">
                      {perk.rank} / {perk.maxRank}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-slate-400">
                    {perk.description}
                  </p>

                  <p className="mt-2 text-xs text-emerald-300">
                    {perk.effects.join(" · ")}
                  </p>

                  <button
                    type="button"
                    disabled={Boolean(perk.lockedReason)}
                    className="mt-4 rounded-md bg-emerald-700 px-4 py-2 text-sm text-white disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                    onClick={() => {
                      const result = store.unlockPerk(perk.id);

                      if (!result.ok) {
                        console.warn(result.error ?? "Perk unavailable");
                      }
                    }}
                  >
                    {perk.lockedReason ??
                      `Unlock rank ${perk.rank + 1} · ${perk.cost} point`}
                  </button>
                </article>
              ))}
          </div>
        </div>
      </div>
      {extra}
      {import.meta.env.DEV && onGrantXP && (
        <button type="button" onClick={() => onGrantXP(selectedSkill)}>
          DEV: +100 XP to selected skill (saved)
        </button>
      )}
    </section>
  );
}
