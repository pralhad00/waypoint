import { useNavigate, Link } from 'react-router-dom';
import { useAppStore } from '../store';
import { EmptyState, Button } from '../components';
import {
  progress,
  studyDaysLeft,
  requiredHoursPerDay,
  remainingMinutes,
  topicStudyMinutes,
  currentCourse,
  overallProgress,
  overallTimeline,
} from '@shared/plan';
import { useToday } from '../hooks/useToday';
import { TimelineBar } from '../components/TimelineBar';
import GlassFolder, { hashString, type ArtRecipe, type FolderFile } from '../components/ui/glass-folder-cards';

/**
 * Back-panel artwork recipes matched to the Waypoint world (charcoal + green,
 * coral for danger, brass for completion) and to the course's status.
 */
const COURSE_ART: Record<'current' | 'next' | 'overdue' | 'complete', ArtRecipe> = {
  current: {
    style: 'streak',
    colors: ['#07090d', '#0e2c1f', '#1f7a55', '#34d399', '#a7f3d0'],
    scale: 0.7, warp: 1.6, angle: -0.62, gloss: 0.4, veins: 0.25,
  },
  next: {
    style: 'streak',
    colors: ['#07090d', '#0d2b2e', '#155e63', '#2dd4bf', '#99f6e4'],
    scale: 0.72, warp: 1.7, angle: 0.42, gloss: 0.3, veins: 0.15,
  },
  overdue: {
    style: 'marble',
    colors: ['#0d0709', '#370f16', '#94344d', '#fb7185', '#fecdd3'],
    scale: 0.68, warp: 3.1, angle: -0.5, gloss: 0.5, veins: 0.55,
  },
  complete: {
    style: 'streak',
    colors: ['#0c0c0e', '#2b2416', '#8a6d1d', '#facc15', '#fef08a'],
    scale: 0.74, warp: 1.5, angle: 0.3, gloss: 0.35, veins: 0,
  },
};

export function DashboardPage() {
  const navigate = useNavigate();
  const { courses, settings } = useAppStore();
  const today = useToday();

  if (courses.length === 0) {
    return (
      <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-16">
        <header className="mb-8">
          <h1 className="text-display-1 text-text-primary">Dashboard</h1>
        </header>
        <div className="py-16 sm:py-24 text-center">
          <EmptyState
            message="No courses yet. Add your first course to start tracking progress."
            action={
              <Button variant="primary" size="lg" onClick={() => navigate('/add-course')}>
                Add Course
              </Button>
            }
          />
        </div>
      </main>
    );
  }

  // Overall stats: minutes across all courses (spec 4.6) and the shared current-course rule
  const totalTopics = courses.reduce((sum, c) => sum + c.topics.length, 0);
  const completedTopics = courses.reduce((sum, c) => sum + c.topics.filter((t) => t.completedAt).length, 0);
  const overallRatio = overallProgress(courses, settings);
  const overallPct = Math.round(overallRatio * 100);
  const overallRemainingMinutes = courses.reduce((sum, c) => sum + remainingMinutes(c, settings), 0);
  const overallStudyHours = (overallRemainingMinutes / 60).toFixed(1);

  const activeCourse = currentCourse(courses, settings);
  const timeline = overallTimeline(courses, today, settings);
  const daysLeft = timeline
    ? timeline.daysLeft
    : activeCourse
      ? studyDaysLeft(activeCourse, today)
      : 0;
  const dailyHours = activeCourse ? requiredHoursPerDay(activeCourse, today, settings).hours : 0;

  return (
    <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-20">
      {/* Masthead */}
      <header className="mb-12">
        <h1 className="text-display-1 text-text-primary">Dashboard</h1>
        <p className="mt-3 text-body text-text-secondary tabular-nums">
          {courses.length} course{courses.length !== 1 ? 's' : ''} &middot; {completedTopics} of {totalTopics} topics complete
        </p>
      </header>

      {/* Overall progress — the page's opening statement */}
      <section className="wp-rise" aria-labelledby="overall-heading">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <h2 id="overall-heading" className="sr-only">Overall progress</h2>
          <p
            className="text-display-2 text-text-primary tabular-nums"
            role="progressbar"
            aria-valuenow={overallPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall progress"
          >
            {overallPct}<span className="text-text-secondary">%</span>
          </p>
          <p className="pb-3 text-body text-text-secondary tabular-nums">
            {overallStudyHours}h of study remaining
          </p>
        </div>
        {timeline ? (
          <>
            <TimelineBar
              className="mt-5"
              actualProgress={timeline.actualProgress}
              expectedProgress={timeline.expectedProgress}
              startLabel="Start"
              endLabel={`Overall deadline: ${settings.overallDeadline}`}
              height={10}
            />
            <div className="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1 text-small text-text-muted">
              <span>The white marker is where today's math says you should be.</span>
              <span className="tabular-nums">
                {timeline.daysLeft} study day{timeline.daysLeft !== 1 ? 's' : ''} left
              </span>
            </div>
          </>
        ) : (
          <p className="mt-5 text-body text-text-secondary">
            No overall deadline set.{' '}
            <Link to="/settings" className="underline">Set it in Settings</Link>{' '}
            to see your overall timeline.
          </p>
        )}
      </section>

      {/* Key figures — flat cells on hairline rules */}
      <dl className="mt-12 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border-subtle border-y border-border-subtle">
        <div className="py-6 sm:pr-6">
          <dt className="text-subheading text-text-secondary">Remaining time</dt>
          <dd className="mt-2 text-heading-1 text-text-primary tabular-nums">{overallStudyHours}h</dd>
          <dd className="mt-1 text-small text-text-muted">At {settings.studyMultiplier}&times; study multiplier</dd>
        </div>
        <div className="py-6 sm:px-6">
          <dt className="text-subheading text-text-secondary">Required per day</dt>
          <dd className="mt-2 text-heading-1 text-text-primary tabular-nums">{dailyHours}h</dd>
          <dd className="mt-1 text-small text-text-muted">
            {activeCourse
              ? <>Plan says {dailyHours}h/day to finish <span className="text-text-secondary">{activeCourse.name}</span> on time</>
              : 'No active course'}
          </dd>
        </div>
        <div className="py-6 sm:pl-6">
          <dt className="text-subheading text-text-secondary">Study days left</dt>
          <dd className="mt-2 text-heading-1 text-text-primary tabular-nums">{daysLeft > 0 ? daysLeft : 0}</dd>
          <dd className="mt-1 text-small text-text-muted">
            {settings.overallDeadline
              ? 'Until overall deadline'
              : activeCourse
                ? `For ${activeCourse.name}`
                : 'No active course'}
          </dd>
        </div>
      </dl>

      {/* Courses — glass folders, one per course */}
      <section className="mt-14" aria-labelledby="courses-heading">
        <h2 id="courses-heading" className="text-heading-1 text-text-primary mb-2">Your Courses</h2>
        <p className="text-small text-text-muted mb-8">
          Hover a folder to lean it open &middot; click to see its topics &middot; pick a topic to open the course.
        </p>
        <div className="grid grid-cols-1 justify-items-center gap-x-10 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((course, i) => {
            const courseProgress = progress(course, settings);
            const coursePct = Math.round(courseProgress * 100);
            const completedCount = course.topics.filter((t) => t.completedAt).length;
            const isCurrent = course.id === activeCourse?.id;
            const isComplete = courseProgress >= 1;
            const isOverdue = requiredHoursPerDay(course, today, settings).status === 'overdue';

            const status = isComplete
              ? { text: 'Complete', cls: 'text-accent-primary-green' }
              : isOverdue
                ? { text: 'Overdue', cls: 'text-accent-soft-coral' }
                : isCurrent
                  ? { text: 'Current', cls: 'text-accent-primary-green' }
                  : { text: 'Up next', cls: 'text-accent-muted-cyan' };

            const artKind: keyof typeof COURSE_ART = isComplete ? 'complete' : isOverdue ? 'overdue' : isCurrent ? 'current' : 'next';
            const accent = isOverdue ? '#fb7185' : '#34d399';

            // Topics as sheets inside the folder; the minutes shown are study
            // time (video x the settings multiplier), not raw video length.
            const sheets: FolderFile[] = course.topics.map((t) => ({
              name: t.title,
              meta: `${Math.round(topicStudyMinutes(t, settings))} min`,
            }));

            return (
              <GlassFolder
                key={course.id}
                label={course.name}
                meta={
                  <>
                    {completedCount} of {course.topics.length} topics &middot;{' '}
                    <span className={status.cls}>{status.text}</span>
                  </>
                }
                tone="dark"
                art={COURSE_ART[artKind]}
                seed={hashString(course.id) % 900}
                progress={coursePct}
                accent={accent}
                action="more"
                menu={[
                  { label: 'Open course', onSelect: () => navigate(`/course/${course.id}`) },
                ]}
                files={sheets}
                onFileSelect={() => navigate(`/course/${course.id}`)}
                width={300}
                appearDelay={i * 120}
              />
            );
          })}
        </div>
      </section>
    </main>
  );
}
