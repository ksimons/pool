import { STATUSES, type TaskStatus } from "@/lib/kanban";

export function StatusSelect({
  value,
  onChange,
}: {
  value: TaskStatus;
  onChange: (status: TaskStatus) => void;
}) {
  return (
    <span className="relative inline-flex items-center text-sm">
      <select
        aria-label="Status"
        value={value}
        onChange={(e) => onChange(e.target.value as TaskStatus)}
        className="appearance-none rounded-md border border-zinc-300 py-1 pl-2 pr-7 forced-colors:appearance-auto"
      >
        {STATUSES.map((s) => (
          <option key={s.id} value={s.id}>{s.label}</option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute right-2 size-3 forced-colors:hidden"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m1.75 4 4.25 4 4.25-4" />
      </svg>
    </span>
  );
}
