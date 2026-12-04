import { Slider } from "./Slider";
import { seek, usePlayhead } from "../lib/player";
import { fmtTime } from "../lib/types";

export function Progress({ duration, className, label, hint, fill }: { duration: number; className: string; label: string; hint?: (v: number) => string; fill?: string }) {
  const time = usePlayhead((s) => s.time);
  return (
    <div className={className}>
      <span className={`${label} text-right`}>{fmtTime(time)}</span>
      <Slider value={time} max={duration || 1} onCommit={seek} className="flex-1" hint={hint} fill={fill} />
      <span className={label}>{fmtTime(duration)}</span>
    </div>
  );
}
