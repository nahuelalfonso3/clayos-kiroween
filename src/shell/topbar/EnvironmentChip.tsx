/**
 * Environment chip (Requirements 6.2, 6.3): a colored dot, the environment's
 * name and the time it started. Text arrives already translated.
 */
export interface EnvironmentChipProps {
  readonly name: string;
  /** For example "since 7:42". */
  readonly since: string;
}

export function EnvironmentChip({ name, since }: EnvironmentChipProps) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 font-ui text-[13px] text-ink">
      <span aria-hidden="true" className="size-2 rounded-full bg-(--clay-dot-sage)" />
      <span>{name}</span>
      <span className="font-mono text-[12px] text-muted">{since}</span>
    </div>
  );
}
