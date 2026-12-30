/** Local date string in "YYYY-MM-DD" format (never UTC timestamps) */
export type ISODate = string;

/** ISO timestamp string (for completedAt) */
export type ISOTimestamp = string;

export interface AppData {
  version: 1;
  settings: Settings;
  courses: Course[];           // order = array order, `order` field kept in sync
  optionalTasks: OptionalTask[];
}

export interface Settings {
  dailyGoalHours: number;         // constant goal, e.g. 3. Tracker only.
  overallDeadline: ISODate | null;
  studyMultiplier: number;        // default 1.5
}

export interface Course {
  id: string;                     // crypto.randomUUID()
  name: string;                   // user can edit; defaults to playlist title
  playlistId: string | null;
  playlistUrl: string | null;
  order: number;                  // study order, 0 = first
  startDate: ISODate;             // default: today
  deadline: ISODate;
  topics: Topic[];                // in roadmap (playlist) order
}

export interface Topic {
  id: string;
  videoId: string | null;         // null for manually added topics
  originalTitle: string;          // exact YouTube title, always kept
  title: string;                  // displayed title; defaults to originalTitle
  description: string;            // truncated to ~1000 chars
  durationSeconds: number;        // video length. Manual topics: user enters minutes
  completedAt: ISOTimestamp | null; // ISO timestamp, null = not done
  notTodayDate: ISODate | null;   // set when user clicks "Not today"
  tasks: TopicTask[];
}

export interface TopicTask {
  id: string;
  text: string;
  estimatedMinutes: number;       // required, default 30
  completedAt: ISOTimestamp | null;
}

export interface OptionalTask {
  id: string;
  text: string;
  estimatedMinutes?: number;      // optional, display only
  done: boolean;
}

/** Status returned by requiredHoursPerDay */
export type DailyStatus = 'complete' | 'overdue' | 'ok';

export interface DailyHoursResult {
  hours: number;
  status: DailyStatus;
}

export interface TimelineMarkerResult {
  totalStudyDays: number;
  elapsedStudyDays: number;
  expectedProgress: number;   // 0..1
  actualProgress: number;     // 0..1
}

export interface OverallTimelineResult extends TimelineMarkerResult {
  daysLeft: number; // study days from today (or earliest start) to the overall deadline
}

export interface TodaysTopicResult {
  topic: Topic;
  skipped: boolean;
}