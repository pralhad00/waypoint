import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore } from '../store';
import { useToday } from '../hooks/useToday';
import {
  topicStudyMinutes,
  todaysTopicList,
  requiredHoursPerDay,
  studyDaysLeft,
  studiedTodayMinutes,
  currentCourse,
} from '@shared/plan';
import { ENTER, EXIT, Collapse } from '../components/motion';
import {
  Button,
  Checkbox,
  Input,
  ProgressBar,
  EmptyState,
  ConfirmDialog,
  StudyLaterDot,
  AILoader,
} from '../components';

export function TodayPage() {
  const {
    courses,
    settings,
    optionalTasks,
    completeTopic,
    uncompleteTopic,
    setTopicNotToday,
    addOptionalTask,
    toggleOptionalTask,
    deleteOptionalTask,
    toggleMustKnowReview,
  } = useAppStore();

  const [newOptionalTask, setNewOptionalTask] = useState('');
  const [newOptionalMinutes, setNewOptionalMinutes] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [expandedMustKnow, setExpandedMustKnow] = useState<string | null>(null);
  const [optionalError, setOptionalError] = useState<string | null>(null);
  const navigate = useNavigate();

  const today = useToday();

  // Find current course using plan.ts function
  const displayCourse = currentCourse(courses, settings);

  // Compute today's data
  const dailyResult = displayCourse
    ? requiredHoursPerDay(displayCourse, today, settings)
    : { hours: 0, status: 'ok' as const };

  const daysLeft = displayCourse
    ? studyDaysLeft(displayCourse, today)
    : 0;

  const todayTopics = displayCourse
    ? todaysTopicList(displayCourse, today, settings)
    : [];

  const studiedMinutes = displayCourse
    ? studiedTodayMinutes(displayCourse, today, settings)
    : 0;

  const dailyGoalMinutes = settings.dailyGoalHours * 60;
  const progressPercent = dailyGoalMinutes > 0 ? Math.min(1, studiedMinutes / dailyGoalMinutes) : 0;

  // Up next: next 3 incomplete, non-skipped topics AFTER today's list (spec 4.7)
  const todaysTopicIds = new Set(todayTopics.map((r) => r.topic.id));
  const upNextTopics = displayCourse
    ? displayCourse.topics
        .filter(
          (t) =>
            t.completedAt === null &&
            t.notTodayDate !== today &&
            !todaysTopicIds.has(t.id)
        )
        .slice(0, 3)
    : [];

  // Warning status words (flat, replacing the pill badges)
  const warnings: { text: string; cls: string }[] = [];
  if (displayCourse && today < displayCourse.startDate) {
    warnings.push({ text: `Starts ${displayCourse.startDate}`, cls: 'text-text-secondary' });
  }
  if (dailyResult.status === 'overdue') {
    warnings.push({ text: 'Overdue', cls: 'text-accent-soft-coral' });
  } else if (dailyResult.status === 'ok') {
    if (daysLeft === 1 && dailyResult.hours > 6) {
      warnings.push({ text: `High load: ${dailyResult.hours}h/day`, cls: 'text-accent-soft-coral' });
    } else if (dailyResult.hours > 6) {
      warnings.push({ text: `High load: ${dailyResult.hours}h/day`, cls: 'text-accent-gold-yellow' });
    }
  }

  // Handle topic completion toggle
  const handleTopicToggle = (topicId: string, checked: boolean) => {
    if (checked) {
      completeTopic(displayCourse!.id, topicId);
    } else {
      uncompleteTopic(displayCourse!.id, topicId);
    }
  };

  // Handle "Not today" button
  const handleNotToday = (topicId: string) => {
    setTopicNotToday(displayCourse!.id, topicId, today);
  };

  // Handle "Start" button for skipped topics
  const handleStartTopic = (topicId: string) => {
    setTopicNotToday(displayCourse!.id, topicId, null);
  };

  const confirmDelete = () => {
    if (deleteConfirm) {
      deleteOptionalTask(deleteConfirm);
      setDeleteConfirm(null);
    }
  };

  // Handle optional tasks
  const handleAddOptionalTask = () => {
    if (!newOptionalTask.trim()) return;
    const minutes =
      newOptionalMinutes.trim() === '' ? undefined : Number(newOptionalMinutes);
    if (minutes !== undefined && (!Number.isFinite(minutes) || minutes <= 0)) {
      setOptionalError('Minutes must be a positive number.');
      return;
    }
    addOptionalTask({
      text: newOptionalTask.trim(),
      estimatedMinutes: minutes,
      done: false,
    });
    setNewOptionalTask('');
    setNewOptionalMinutes('');
    setOptionalError(null);
  };

  // First launch: open directly on the Add Course form (spec 5)
  if (courses.length === 0) {
    return <Navigate to="/add-course" replace />;
  }

  if (!displayCourse) {
    return (
      <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-16">
        <header className="mb-8">
          <h1 className="text-display-1 text-text-primary">Today</h1>
        </header>
        <div className="py-16 sm:py-24 text-center">
          <EmptyState
            message="All courses complete."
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

  return (
    <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-20">
      {/* Masthead */}
      <header className="mb-12">
        <h1 className="text-display-1 text-text-primary">Today</h1>
        <p className="mt-3 text-body text-text-secondary">
          {today} &middot;{' '}
          {/* Course name links to its topic-detail page (the roadmap).
              Quiet underline-on-hover; arrow slides as feedback. */}
          <Link
            to={`/course/${displayCourse.id}`}
            className="group inline-flex items-baseline gap-1.5 font-medium text-text-primary no-underline hover:underline underline-offset-4 decoration-border-subtle"
          >
            {displayCourse.name}
            <svg
              className="w-4 h-4 self-center text-text-muted transition-transform duration-200 ease-out group-hover:translate-x-1 group-hover:text-accent-primary-green"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </Link>
        </p>
      </header>

      {/* Daily number — the page's opening statement */}
      <section className="wp-rise" aria-labelledby="daily-heading">
        <h2 id="daily-heading" className="sr-only">Daily target</h2>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div>
            <p className="text-display-2 text-text-primary tabular-nums" aria-live="polite">{dailyResult.hours}h</p>
            <p className="mt-1 text-body text-text-secondary">study target for today</p>
          </div>
          <p className="pb-3 text-body text-text-secondary tabular-nums">
            {dailyResult.status === 'complete'
              ? <span className="font-medium text-accent-primary-green">Complete</span>
              : daysLeft > 0
                ? `${daysLeft} study day${daysLeft !== 1 ? 's' : ''} left`
                : 'No study days left'}
          </p>
        </div>
        {warnings.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-body font-medium">
            {warnings.map((w) => (
              <span key={w.text} className={w.cls} role="status">{w.text}</span>
            ))}
          </p>
        )}

        {/* Daily goal bar — display only, never feeds the plan */}
        <div className="mt-10 flex items-center justify-between mb-3">
          <span className="text-subheading text-text-secondary">Daily goal</span>
          <span className="text-body tabular-nums font-medium text-text-primary">
            {(studiedMinutes / 60).toFixed(1)}h of {settings.dailyGoalHours}h goal
          </span>
        </div>
        <ProgressBar value={progressPercent} showLabel={false} height={8} animate animateDelay={100} label="Daily goal progress" />
        <div className="mt-2 flex justify-end">
          {/* Remounts when the value changes — the tiny scale pulse is the
              acknowledgment that completing a topic moved the number. */}
          <motion.span
            key={Math.round(progressPercent * 100)}
            initial={{ scale: 1.08, color: '#34d399' }}
            animate={{ scale: 1, color: '#6b7280' }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="text-small tabular-nums inline-block origin-right"
          >
            {Math.round(progressPercent * 100)}% complete
          </motion.span>
        </div>
      </section>

      {/* Today's Study */}
      <section className="mt-14" aria-labelledby="study-heading">
        <h2 id="study-heading" className="text-heading-1 text-text-primary mb-3">
          Today&apos;s study
        </h2>

        {todayTopics.length === 0 ? (
          <div className="border-y border-border-subtle">
            <EmptyState message="All caught up for today!" />
          </div>
        ) : (
          <ul className="divide-y divide-border-subtle border-y border-border-subtle">
            <AnimatePresence initial={false}>
              {todayTopics.map(({ topic, skipped }, index) => {
                const isFirst = index === 0 && !skipped;
                return (
                  /* Rows explain their own mutability: "Not today" collapses
                     the row out, restoring ("Start") collapses it in. Height
                     animates on the li; the row's padding lives on an inner
                     div so the collapse reaches zero. */
                  <motion.li
                    key={topic.id}
                    className="overflow-hidden"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1, transition: ENTER }}
                    exit={{ height: 0, opacity: 0, transition: EXIT }}
                  >
                    <motion.div
                      animate={{ opacity: topic.completedAt || skipped ? 0.6 : 1 }}
                      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                      className="py-6"
                    >
                      <div className="flex items-start gap-5">
                        <Checkbox
                          checked={!!topic.completedAt}
                          onChange={(e: ChangeEvent<HTMLInputElement>) => handleTopicToggle(topic.id, e.target.checked)}
                          disabled={skipped}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                            <h3 className={`text-heading-2 font-semibold ${skipped ? 'text-text-secondary line-through' : 'text-text-primary'}`}>
                              {isFirst && (
                                <span aria-hidden="true" className="inline-block w-2 h-2 rounded-full bg-accent-primary-green mr-3 align-baseline" />
                              )}
                              {topic.title}
                            </h3>
                            <div className="flex items-center gap-4 text-small text-text-muted tabular-nums shrink-0">
                              {topic.ai.status === 'pending' && (
                                <span className="inline-flex items-center gap-2">
                                  <AILoader size={14} label="AI generating this topic's title and must-know" />
                                  <span>AI generating</span>
                                </span>
                              )}
                              {topic.ai.status === 'loading' && (
                                <span className="inline-flex items-center gap-2">
                                  <AILoader size={14} label="AI generating this topic's title and must-know" />
                                  <span>AI generating...</span>
                                </span>
                              )}
                              {/* Study minutes = video time x the settings
                                  multiplier — the same figure the daily math
                                  counts, so what you see is what it costs */}
                              <span>{Math.round(topicStudyMinutes(topic, settings))} min</span>
                            </div>
                          </div>

                          {/* Expandable Must-Know */}
                          {topic.mustKnow.length > 0 && (
                            <div className="mt-4 pt-4 border-t border-border-subtle">
                              <button
                                type="button"
                                className="flex items-center gap-2 text-small text-text-secondary hover:text-text-primary transition-colors"
                                aria-expanded={expandedMustKnow === topic.id}
                                onClick={() => setExpandedMustKnow(expandedMustKnow === topic.id ? null : topic.id)}
                              >
                                <span>
                                  {topic.mustKnow.length} must-know
                                  {topic.mustKnow.some(i => i.needsReview) && (
                                    <span
                                      className="ml-2 inline-block w-2 h-2 rounded-full bg-accent-gold-yellow"
                                      role="img"
                                      aria-label={`${topic.mustKnow.filter(i => i.needsReview).length} marked to study later`}
                                    />
                                  )}
                                </span>
                                <svg
                                  className={`w-4 h-4 transition-transform duration-200 ${expandedMustKnow === topic.id ? 'rotate-180' : ''}`}
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  aria-hidden="true"
                                >
                                  <polyline points="6 9 12 15 18 9" />
                                </svg>
                              </button>
                              <AnimatePresence initial={false}>
                                {expandedMustKnow === topic.id && (
                                  <Collapse>
                                    <ul className="pt-4 space-y-2 pl-5 border-l border-border-subtle">
                                      {topic.mustKnow.map((item) => (
                                        <li key={item.id} className="flex items-center gap-3 text-small">
                                          <span className={item.needsReview ? 'text-accent-gold-yellow' : 'text-text-primary'}>
                                            {item.text}
                                          </span>
                                          <StudyLaterDot
                                            marked={item.needsReview}
                                            onToggle={() => toggleMustKnowReview(displayCourse!.id, topic.id, item.id)}
                                          />
                                        </li>
                                      ))}
                                    </ul>
                                  </Collapse>
                                )}
                              </AnimatePresence>
                            </div>
                          )}

                          {/* Not today / Open topic actions */}
                          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                            {skipped ? (
                              <button
                                type="button"
                                onClick={() => handleStartTopic(topic.id)}
                                className="text-small font-medium text-accent-primary-green hover:text-accent-neon-mint transition-colors duration-[120ms] ease-out"
                              >
                                Start
                              </button>
                            ) : (
                              <Button variant="text" size="sm" onClick={() => handleNotToday(topic.id)}>
                                Not today
                              </Button>
                            )}
                            {/* Get inside the topic: deep-links to its detail on
                                the course page (scrolls + flash-marks the row) */}
                            <Link
                              to={`/course/${displayCourse.id}#topic-${topic.id}`}
                              className="group inline-flex items-center gap-1 text-small text-text-secondary no-underline hover:text-text-primary transition-colors duration-[120ms] ease-out"
                              aria-label={`Open “${topic.title}” details on the course page`}
                            >
                              Open
                              <svg
                                className="w-3.5 h-3.5 text-text-muted transition-transform duration-200 ease-out group-hover:translate-x-1 group-hover:text-accent-primary-green"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M5 12h14" />
                                <path d="m12 5 7 7-7 7" />
                              </svg>
                            </Link>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </section>

      {/* Up Next */}
      {upNextTopics.length > 0 && (
        <section className="mt-14" aria-labelledby="upnext-heading">
          <h2 id="upnext-heading" className="text-heading-1 text-text-primary mb-3">Up next</h2>
          <ul className="divide-y divide-border-subtle border-y border-border-subtle">
            {upNextTopics.map((topic) => (
              <li key={topic.id} className="py-4">
                {/* Whole row is the link into the topic's details */}
                <Link
                  to={`/course/${displayCourse.id}#topic-${topic.id}`}
                  className="group flex items-baseline justify-between gap-6 no-underline"
                >
                  <span className="text-body text-text-secondary truncate transition-colors duration-[120ms] group-hover:text-text-primary">
                    {topic.title}
                  </span>
                  <span className="text-small text-text-muted tabular-nums shrink-0 transition-colors duration-[120ms] group-hover:text-accent-primary-green">
                    {Math.round(topicStudyMinutes(topic, settings))} min
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Optional Tasks */}
      <section className="mt-14" aria-labelledby="optional-heading">
        <h2 id="optional-heading" className="text-heading-1 text-text-primary mb-6">Optional tasks</h2>

        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <Input
            value={newOptionalTask}
            onChange={(e) => setNewOptionalTask(e.target.value)}
            placeholder="Add optional task..."
            className="flex-1"
          />
          <Input
            type="number"
            value={newOptionalMinutes}
            onChange={(e) => setNewOptionalMinutes(e.target.value)}
            placeholder="Minutes (opt)"
            className="w-full sm:w-28"
          />
          <Button variant="primary" size="md" className="w-full sm:w-auto" onClick={handleAddOptionalTask}>
            Add
          </Button>
        </div>
        {optionalError && (
          <p className="-mt-3 mb-4 text-small text-accent-soft-coral" role="alert">{optionalError}</p>
        )}

        {optionalTasks.length === 0 ? (
          <p className="border-y border-border-subtle py-8 text-center text-body text-text-muted">
            No optional tasks yet
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle border-y border-border-subtle">
            <AnimatePresence initial={false}>
              {optionalTasks.map((task) => (
                <motion.li
                  key={task.id}
                  className="overflow-hidden"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1, transition: ENTER }}
                  exit={{ height: 0, opacity: 0, transition: EXIT }}
                >
                  <motion.div
                    animate={{ opacity: task.done ? 0.6 : 1 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className="py-4 flex items-center gap-4"
                  >
                    <Checkbox
                      checked={task.done}
                      onChange={() => toggleOptionalTask(task.id)}
                    />
                    <div className="flex-1 min-w-0">
                      <p className={`text-body ${task.done ? 'line-through text-text-muted' : 'text-text-primary'}`}>
                        {task.text}
                      </p>
                      {task.estimatedMinutes && (
                        <span className="text-small text-text-muted tabular-nums">~{task.estimatedMinutes} min</span>
                      )}
                    </div>
                    <Button
                      variant="text"
                      size="sm"
                      onClick={() => setDeleteConfirm(task.id)}
                    >
                      Delete
                    </Button>
                  </motion.div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>

      {/* Confirm Dialog */}
      {deleteConfirm && (
        <ConfirmDialog
          isOpen
          title="Delete"
          message="Delete this optional task?"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteConfirm(null)}
          variant="danger"
        />
      )}

    </main>
  );
}
