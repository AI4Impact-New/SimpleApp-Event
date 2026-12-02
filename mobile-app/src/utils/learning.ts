// Course-learning rules shared by the app and browser layouts of the course screen.
import type { AccessState, CourseContent, CourseResource, LearningClass } from '@/types/learning';

export const REQUIREMENT_LABELS: Record<string, string> = {
  recorded_lectures: 'Complete all recorded lectures',
  live_attendance: 'Attend the required live classes',
  exam: 'Pass all assessments',
  configured_learning_activities: 'This course has no learning activities configured yet',
};

/** Combine recording readiness with the server's seven-day access window. */
export function lectureAccess(lecture: LearningClass): AccessState {
  if (lecture.video_status !== 'ready') return 'not_ready';
  return lecture.access_state ?? 'available';
}

export type CurriculumEntry =
  | { kind: 'lecture'; key: string; lecture: LearningClass; resources: CourseResource[] }
  | { kind: 'resource'; key: string; title: string; resources: CourseResource[] };

export interface CurriculumModule {
  key: string;
  title: string;
  resources: CourseResource[];
  entries: CurriculumEntry[];
  lectures: LearningClass[];
}

/**
 * Group recorded classes under the imported module outline. Lectures keep their LearningClass row
 * (progress, lock state, player); outline entries without a recorded class are resource-only.
 * Recorded classes the outline does not mention (added manually) are returned as `ungrouped`.
 */
export function groupCurriculum(recorded: LearningClass[], content?: CourseContent | null) {
  const byId = new Map(recorded.map((lecture) => [lecture.id, lecture]));
  const used = new Set<string>();
  const modules: CurriculumModule[] = (content?.modules ?? []).map((module, moduleIndex) => {
    const entries = module.lectures.map((entry, index): CurriculumEntry => {
      const lecture = entry.id ? byId.get(entry.id) : undefined;
      const key = entry.lesson_id ?? entry.id ?? `${moduleIndex}-${index}`;
      if (lecture) {
        used.add(lecture.id);
        return { kind: 'lecture', key, lecture, resources: entry.resources ?? [] };
      }
      return { kind: 'resource', key, title: entry.title, resources: entry.resources ?? [] };
    }).filter((entry) => entry.kind === 'lecture' || entry.resources.length > 0);
    return {
      key: module.id ?? String(moduleIndex),
      title: module.title,
      resources: module.resources ?? [],
      entries,
      lectures: entries.flatMap((entry) => (entry.kind === 'lecture' ? [entry.lecture] : [])),
    };
  }).filter((module) => module.entries.length > 0 || module.resources.length > 0);
  return { modules, ungrouped: recorded.filter((lecture) => !used.has(lecture.id)) };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}
