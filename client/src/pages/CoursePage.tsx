import { useState, useEffect, useRef } from 'react';
import type { ChangeEvent } from 'react';
import { useParams, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore } from '../store';
import { EmptyState, Button, Input, Checkbox, ConfirmDialog, StudyLaterDot, AILoader, ProgressBar } from '../components';
import { ENTER, EXIT, Collapse } from '../components/motion';
import { progress, remainingMinutes, studyDaysLeft, requiredHoursPerDay, topicStudyMinutes, currentCourse } from '@shared/plan';
import { useToday } from '../hooks/useToday';

/** Positive minutes from a text input, or null when empty/invalid/zero/negative. */
function parsePositiveMinutes(raw: string): number | null {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

export function CoursePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const course = useAppStore((state) => state.courses.find((c) => c.id === id) ?? null);
  const { deleteTopic, completeTopic, uncompleteTopic, setTopicNotToday, toggleMustKnowReview, addTopicTask, updateTopicTask, deleteTopicTask, completeTopicTask, uncompleteTopicTask, addTopic, deleteCourse, generateTopic, generatePendingTopics, retryFailedTopics } = useAppStore();

  const [expandedMustKnow, setExpandedMustKnow] = useState<string | null>(null);
  const [expandedTasks, setExpandedTasks] = useState<string | null>(null);
  const [showAddTopic, setShowAddTopic] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newTopicDuration, setNewTopicDuration] = useState('');
  const [topicError, setTopicError] = useState<string | null>(null);
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskMinutes, setNewTaskMinutes] = useState('30');
  const [taskError, setTaskError] = useState<string | null>(null);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskText, setEditTaskText] = useState('');
  const [editTaskMinutes, setEditTaskMinutes] = useState('30');
  const [deleteTopicConfirm, setDeleteTopicConfirm] = useState<string | null>(null);
  const [deleteCourseConfirm, setDeleteCourseConfirm] = useState(false);
  const [showStudyLater, setShowStudyLater] = useState(false);
  const [taskComposerFor, setTaskComposerFor] = useState<string | null>(null);

  /* Deep-link wayfinding: Today's "Open" links to /course/:id#topic-<id>.
     Scroll the row into view (clearing the fixed nav via scroll-mt), flash a
     green tint on it, then strip the hash so a refresh doesn't re-flash. */
  const location = useLocation();
  const [flashTopic, setFlashTopic] = useState<string | null>(null);
  const flashTimer = useRef<number | null>(null);

  useEffect(() => {
    const match = location.hash.match(/^#topic-(.+)$/);
    if (!match) return;
    const el = document.getElementById(`topic-${match[1]}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setFlashTopic(match[1]);
    window.history.replaceState(null, '', window.location.pathname);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashTopic(null), 1600);
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
    };
  }, [location.hash, id]);

  const today = useToday();

  if (!course) {
    return (
      <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-16">
        <header className="mb-8">
          <h1 className="text-display-1 text-text-primary">Course not found</h1>
        </header>
        <div className="border-y border-border-subtle py-16 sm:py-24 text-center">
          <EmptyState
            message="This course may have been deleted."
            action={
              <Button variant="default" onClick={() => navigate('/dashboard')}>
                Back to Dashboard
              </Button>
            }
          />
        </div>
      </main>
    );
  }

  const settings = useAppStore.getState().settings;
  const isCurrentCourse = currentCourse(useAppStore.getState().courses, settings)?.id === course.id;
  const courseProgress = progress(course, settings);
  const remainingMins = remainingMinutes(course, settings);
  const remainingHours = (remainingMins / 60).toFixed(1);
  const daysLeft = studyDaysLeft(course, today);
  const dailyResult = requiredHoursPerDay(course, today, settings);

  const studyLaterItems = course.topics.flatMap(topic =>
    topic.mustKnow
      .filter(item => item.needsReview)
      .map(item => ({ ...item, topicTitle: topic.title, topicId: topic.id }))
  );

  // Deadline pressure warnings — same honest language as the Today page.
  const warnings: { text: string; cls: string }[] = [];
  if (dailyResult.status === 'overdue') {
    warnings.push({ text: 'Overdue', cls: 'text-accent-soft-coral' });
  } else if (dailyResult.status === 'ok' && daysLeft > 0) {
    if (daysLeft === 1 && dailyResult.hours > 6) {
      warnings.push({ text: `High load: ${dailyResult.hours}h/day`, cls: 'text-accent-soft-coral' });
    } else if (dailyResult.hours > 6) {
      warnings.push({ text: `High load: ${dailyResult.hours}h/day`, cls: 'text-accent-gold-yellow' });
    }
  }

  const handleToggleTopic = (topicId: string, checked: boolean) => {
    if (checked) completeTopic(course.id, topicId);
    else uncompleteTopic(course.id, topicId);
  };

  const handleNotToday = (topicId: string) => {
    setTopicNotToday(course.id, topicId, today);
  };

  const handleStartTopic = (topicId: string) => {
    setTopicNotToday(course.id, topicId, null);
  };

  const handleAddTopic = () => {
    const title = newTopicTitle.trim();
    if (!title) {
      setTopicError('Enter a topic title.');
      return;
    }
    const minutes = parsePositiveMinutes(newTopicDuration);
    if (minutes === null) {
      setTopicError('Enter a duration in minutes above 0.');
      return;
    }
    addTopic(course.id, {
      videoId: null,
      originalTitle: title,
      title,
      description: '',
      durationSeconds: minutes * 60,
      completedAt: null,
      notTodayDate: null,
      mustKnow: [],
      ai: { status: 'pending' },
      tasks: [],
    });
    setNewTopicTitle('');
    setNewTopicDuration('');
    setTopicError(null);
    setShowAddTopic(false);
  };

  const handleAddTask = (topicId: string) => {
    if (!newTaskText.trim()) return;
    const minutes = parsePositiveMinutes(newTaskMinutes);
    if (minutes === null) {
      setTaskError('Minutes must be a positive number.');
      return;
    }
    addTopicTask(course.id, topicId, { text: newTaskText.trim(), estimatedMinutes: minutes, completedAt: null });
    setNewTaskText('');
    setNewTaskMinutes('30');
    setTaskError(null);
  };

  const startEditTask = (task: { id: string; text: string; estimatedMinutes: number }) => {
    setEditingTaskId(task.id);
    setEditTaskText(task.text);
    setEditTaskMinutes(String(task.estimatedMinutes));
    setTaskError(null);
  };

  const saveEditTask = (topicId: string, taskId: string) => {
    const text = editTaskText.trim();
    const minutes = parsePositiveMinutes(editTaskMinutes);
    if (!text || minutes === null) {
      setTaskError('Enter a task and minutes above 0.');
      return;
    }
    updateTopicTask(course.id, topicId, taskId, { text, estimatedMinutes: minutes });
    setEditingTaskId(null);
    setTaskError(null);
  };

  // --- AI generation (spec §9.1: Retry for failed, manual Generate for pending) ---
  // The server queue owns the work; the store polls status and updates topics.

  const failedTopics = course.topics.filter((t) => t.ai.status === 'failed');
  const pendingTopics = course.topics.filter((t) => t.ai.status === 'pending');
  const aiBatchBusy = course.topics.some((t) => t.ai.status === 'loading');

  const handleGenerateAI = (topicId: string) => generateTopic(course.id, topicId);
  const handleRetryFailed = () => retryFailedTopics(course.id);
  const handleGeneratePending = () => generatePendingTopics(course.id);

  return (
    <main className="pt-28 px-4 sm:px-6 max-w-[960px] mx-auto pb-20">
      {/* Back link */}
      <NavLink to="/dashboard" className="inline-flex items-center gap-2 text-body text-text-secondary hover:text-text-primary mb-8 transition-colors">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <line x1="19" y1="12" x2="5" y2="12" />
          <polyline points="12 19 5 12 12 5" />
        </svg>
        Back
      </NavLink>

      {/* Masthead */}
      <header>
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <div className="min-w-0">
            <h1 className="text-display-1 text-text-primary break-words">{course.name}</h1>
            <p className="mt-3 text-body text-text-secondary tabular-nums">
              {course.deadline} &middot; {course.topics.length} topic{course.topics.length !== 1 ? 's' : ''}
            </p>
          </div>
          <div className="flex items-center">
            <Button variant="text" size="sm" onClick={() => setDeleteCourseConfirm(true)}>
              Delete course
            </Button>
          </div>
        </div>
      </header>

      {/* Course standing — the page's opening statement */}
      <section className="wp-rise mt-10" aria-labelledby="standing-heading">
        <h2 id="standing-heading" className="sr-only">Course standing</h2>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
          <div>
            <p className="text-display-2 text-text-primary tabular-nums" aria-live="polite">
              {Math.round(courseProgress * 100)}%
            </p>
            <p className="mt-1 text-body text-text-secondary">course complete</p>
          </div>
          <div className="flex flex-wrap gap-x-10 gap-y-2 pb-3 tabular-nums">
            <div className="text-right">
              <p className="text-small text-text-muted">Remaining</p>
              <p className="text-body font-medium text-text-primary">{remainingHours}h</p>
            </div>
            {isCurrentCourse && (
              <div className="text-right">
                <p className="text-small text-text-muted">Required</p>
                <p className="text-body font-medium text-text-primary">{dailyResult.hours}h/day</p>
              </div>
            )}
            <div className="text-right">
              <p className="text-small text-text-muted">Days left</p>
              <p className="text-body font-medium text-text-primary">{daysLeft}</p>
            </div>
          </div>
        </div>
        {warnings.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-body font-medium">
            {warnings.map((w) => (
              <span key={w.text} className={w.cls} role="status">{w.text}</span>
            ))}
          </p>
        )}
        <ProgressBar
          value={courseProgress}
          showLabel={false}
          height={8}
          animate
          animateDelay={100}
          label="Course progress"
          className="mt-8"
        />
      </section>

      {/* Study Later */}
      {studyLaterItems.length > 0 && (
        <div className="mt-10 border-y border-border-subtle" role="status">
          <div className="py-4 flex items-center justify-between gap-4">
            <span className="flex items-center gap-3 text-body text-text-primary">
              <span aria-hidden="true" className="w-2 h-2 rounded-full bg-accent-gold-yellow shrink-0" />
              {studyLaterItems.length} must-know item{studyLaterItems.length !== 1 ? 's' : ''} marked to study later
            </span>
            <Button variant="text" size="sm" onClick={() => setShowStudyLater((v) => !v)}>
              {showStudyLater ? 'Hide' : 'View'}
            </Button>
          </div>
          {showStudyLater && (
            <ul className="divide-y divide-border-subtle">
              {studyLaterItems.map((item) => (
                <li key={item.id} className="py-4 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <p className="text-body font-medium text-accent-gold-yellow">{item.text}</p>
                    <p className="mt-0.5 text-small text-text-muted truncate">From {item.topicTitle}</p>
                  </div>
                  <StudyLaterDot
                    marked
                    onToggle={() => toggleMustKnowReview(course.id, item.topicId, item.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Topics */}
      <section className="mt-14" aria-labelledby="topics-heading">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
          <h2 id="topics-heading" className="text-heading-1 text-text-primary">Topics</h2>
          <div className="flex items-center gap-2">
            {pendingTopics.length > 0 && (
              <Button
                variant="text"
                size="sm"
                onClick={handleGeneratePending}
                disabled={aiBatchBusy}
              >
                {aiBatchBusy ? 'Generating…' : `Generate pending (${pendingTopics.length})`}
              </Button>
            )}
            {failedTopics.length > 0 && (
              <Button
                variant="text"
                size="sm"
                onClick={handleRetryFailed}
                disabled={aiBatchBusy}
              >
                {aiBatchBusy ? 'Generating…' : `Retry failed (${failedTopics.length})`}
              </Button>
            )}
            <Button
              variant={showAddTopic ? 'text' : course.topics.length === 0 ? 'default' : 'text'}
              size="sm"
              onClick={() => setShowAddTopic((v) => !v)}
              aria-expanded={showAddTopic}
            >
              Add topic
            </Button>
          </div>
        </div>

        {/* Inline add-topic form — replaces the old blocking dialog */}
        {showAddTopic && (
          <div className="py-5 flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-[180px]">
              <Input
                value={newTopicTitle}
                onChange={(e) => setNewTopicTitle(e.target.value)}
                placeholder="New topic title"
                label="Topic title"
              />
            </div>
            <div className="w-full sm:w-28">
              <Input
                type="number"
                min="1"
                value={newTopicDuration}
                onChange={(e) => setNewTopicDuration(e.target.value)}
                placeholder="30"
                label="Minutes"
              />
            </div>
            <Button variant="primary" size="md" className="w-full sm:w-auto" onClick={handleAddTopic}>
              Add
            </Button>
            {topicError && (
              <p className="text-small text-accent-soft-coral basis-full" role="alert">{topicError}</p>
            )}
          </div>
        )}

        {course.topics.length === 0 ? (
          <div className="border-y border-border-subtle">
            <EmptyState
              message="No topics yet"
              action={
                <Button variant="primary" onClick={() => setShowAddTopic(true)}>Add Topic</Button>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border-subtle border-y border-border-subtle">
            {/* Rows arrive when a manual topic is added and collapse out when
                one is deleted — the list explains its own mutation. First
                render paints complete (initial off): no load choreography. */}
            <AnimatePresence initial={false}>
            {course.topics.map((topic) => {
              const skipped = topic.notTodayDate === today;
              const expandedMK = expandedMustKnow === topic.id;
              const expandedT = expandedTasks === topic.id;
              const composerOpen = taskComposerFor === topic.id;
              const aiBusy = topic.ai.status === 'pending' || topic.ai.status === 'loading';
              return (
                <motion.li
                  key={topic.id}
                  id={`topic-${topic.id}`}
                  className={`overflow-hidden scroll-mt-32 ${flashTopic === topic.id ? 'wp-flash' : ''}`}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1, transition: ENTER }}
                  exit={{ height: 0, opacity: 0, transition: EXIT }}
                >
                  <motion.div
                    animate={{ opacity: skipped || topic.completedAt ? 0.6 : 1 }}
                    transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    className="py-6"
                  >
                  <div className="flex items-start gap-5">
                    <Checkbox
                      checked={!!topic.completedAt}
                      onChange={(e: ChangeEvent<HTMLInputElement>) => handleToggleTopic(topic.id, e.target.checked)}
                      disabled={skipped}
                    />
                    <div className="flex-1 min-w-0">
                      {/* Title · meta cluster — counts and toggles beside the title, actions below */}
                      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
                        <h3 className={`text-heading-2 font-semibold ${topic.completedAt ? 'text-text-secondary line-through' : 'text-text-primary'}`}>
                          {topic.title}
                          {topic.videoId && (
                            <a
                              href={`https://www.youtube.com/watch?v=${topic.videoId}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Watch "${topic.title}" on YouTube`}
                              className="inline-flex items-center ml-3 align-baseline text-text-muted hover:text-accent-primary-green transition-colors"
                            >
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.376.505A3.017 3.017 0 0 0 .502 6.186C0 7.548 0 12 0 12s0 4.452.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.376-.505a3.015 3.015 0 0 0 2.122-2.136C24 16.452 24 12 24 12s0-4.452-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
                              </svg>
                            </a>
                          )}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-small text-text-muted tabular-nums shrink-0">
                          {aiBusy && (
                            <span className="flex items-center gap-2 text-text-secondary">
                              <AILoader size={14} label="AI generating this topic's title and must-know" />
                              Generating
                            </span>
                          )}
                          {/* Study minutes = video time x the settings multiplier,
                              same figure the daily math counts */}
                          <span>{Math.round(topicStudyMinutes(topic, settings))} min</span>
                          {topic.mustKnow.length > 0 && (
                            <button
                              type="button"
                              className="flex items-center gap-1.5 text-text-muted hover:text-text-primary transition-colors duration-[120ms]"
                              aria-expanded={expandedMK}
                              onClick={() => setExpandedMustKnow(expandedMK ? null : topic.id)}
                            >
                              <span>{topic.mustKnow.length} must-know</span>
                              {topic.mustKnow.some((i) => i.needsReview) && (
                                <span
                                  className="w-2 h-2 rounded-full bg-accent-gold-yellow"
                                  role="img"
                                  aria-label={`${topic.mustKnow.filter((i) => i.needsReview).length} marked to study later`}
                                />
                              )}
                              <svg
                                className={`w-4 h-4 transition-transform duration-[120ms] ${expandedMK ? 'rotate-180' : ''}`}
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                aria-hidden="true"
                              >
                                <polyline points="6 9 12 15 18 9" />
                              </svg>
                            </button>
                          )}
                          <button
                            type="button"
                            className="flex items-center gap-1.5 text-text-muted hover:text-text-primary transition-colors duration-[120ms]"
                            aria-expanded={expandedT}
                            onClick={() => setExpandedTasks(expandedT ? null : topic.id)}
                          >
                            <span>{topic.tasks.length > 0 ? `${topic.tasks.length} task${topic.tasks.length !== 1 ? 's' : ''}` : 'Add tasks'}</span>
                            <svg
                              className={`w-4 h-4 transition-transform duration-[120ms] ${expandedT ? 'rotate-180' : ''}`}
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              aria-hidden="true"
                            >
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      {/* AI failure — one honest line, technical detail kept in the tooltip */}
                      {topic.ai.status === 'failed' && (
                        <p className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-small text-accent-soft-coral" role="alert">
                          <span>AI couldn&rsquo;t generate this topic</span>
                          <button
                            type="button"
                            onClick={() => handleGenerateAI(topic.id)}
                            title={topic.ai.error ?? 'Retry AI generation'}
                            className="text-small text-text-secondary hover:text-text-primary transition-colors duration-[120ms]"
                          >
                            Retry
                          </button>
                        </p>
                      )}

                      {/* Actions — one quiet, right-aligned group */}
                      <div className="mt-3 flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
                        {topic.ai.status === 'pending' && (
                          <Button variant="text" size="sm" onClick={() => handleGenerateAI(topic.id)} title="Generate title and must-know with AI">
                            Generate
                          </Button>
                        )}
                        {skipped ? (
                          <button
                            type="button"
                            onClick={() => handleStartTopic(topic.id)}
                            className="text-small font-medium text-accent-primary-green hover:text-accent-neon-mint transition-colors duration-[120ms]"
                          >
                            Start
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleNotToday(topic.id)}
                            className="text-small text-text-secondary hover:text-text-primary transition-colors duration-[120ms]"
                          >
                            Not today
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTopicConfirm(topic.id)}
                          className="text-small text-text-secondary hover:text-text-primary transition-colors duration-[120ms]"
                        >
                          Delete
                        </button>
                      </div>

                      {/* Expandable Must-Know — read-only keywords, study-later dot;
                          open/close animates, chevron turns in CSS */}
                      {topic.mustKnow.length > 0 && (
                        <AnimatePresence initial={false}>
                          {expandedMK && (
                            <Collapse>
                              <ul className="pt-4 space-y-2 pl-5 border-l border-border-subtle">
                                {topic.mustKnow.map((item) => (
                                  <li key={item.id} className="flex items-center gap-3 text-small">
                                    <span className={item.needsReview ? 'text-accent-gold-yellow' : 'text-text-primary'}>
                                      {item.text}
                                    </span>
                                    <StudyLaterDot
                                      marked={item.needsReview}
                                      onToggle={() => toggleMustKnowReview(course.id, topic.id, item.id)}
                                    />
                                  </li>
                                ))}
                              </ul>
                            </Collapse>
                          )}
                        </AnimatePresence>
                      )}

                      {/* Tasks — compact rows, muted icon delete, one collapsed add line;
                          the panel and its rows all animate their mounting/removal */}
                      <AnimatePresence initial={false}>
                        {expandedT && (
                          <Collapse key="panel">
                            <div className="pt-4">
                              {topic.tasks.length > 0 && (
                                <ul className="divide-y divide-border-subtle border-y border-border-subtle">
                                  <AnimatePresence initial={false}>
                                    {topic.tasks.map((task) => (
                                      <motion.li
                                        key={task.id}
                                        className="overflow-hidden"
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: 'auto', opacity: 1, transition: ENTER }}
                                        exit={{ height: 0, opacity: 0, transition: EXIT }}
                                      >
                                        <motion.div
                                          animate={{ opacity: task.completedAt ? 0.6 : 1 }}
                                          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                                          className="py-3 flex flex-wrap items-center gap-4"
                                        >
                                          {editingTaskId === task.id ? (
                                            <>
                                              <Input
                                                value={editTaskText}
                                                onChange={(e) => setEditTaskText(e.target.value)}
                                                aria-label="Task text"
                                                className="flex-1 min-w-[140px]"
                                              />
                                              <Input
                                                type="number"
                                                min="1"
                                                value={editTaskMinutes}
                                                onChange={(e) => setEditTaskMinutes(e.target.value)}
                                                aria-label="Estimated minutes"
                                                className="w-24"
                                              />
                                              <Button variant="default" size="sm" onClick={() => saveEditTask(topic.id, task.id)}>
                                                Save
                                              </Button>
                                              <Button variant="text" size="sm" onClick={() => { setEditingTaskId(null); setTaskError(null); }}>
                                                Cancel
                                              </Button>
                                            </>
                                          ) : (
                                            <>
                                              <Checkbox
                                                checked={!!task.completedAt}
                                                onChange={(e: ChangeEvent<HTMLInputElement>) => e.target.checked ? completeTopicTask(course.id, topic.id, task.id) : uncompleteTopicTask(course.id, topic.id, task.id)}
                                              />
                                              <p className={`flex-1 min-w-0 text-body ${task.completedAt ? 'line-through text-text-muted' : 'text-text-primary'}`}>
                                                {task.text}
                                              </p>
                                              <span className="text-small text-text-muted tabular-nums shrink-0">
                                                {task.estimatedMinutes} min{task.completedAt ? ' · Completed' : ''}
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() => startEditTask(task)}
                                                aria-label={`Edit task "${task.text}"`}
                                                className="shrink-0 text-small text-text-secondary hover:text-text-primary transition-colors duration-[120ms]"
                                              >
                                                Edit
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => deleteTopicTask(course.id, topic.id, task.id)}
                                                aria-label={`Delete task "${task.text}"`}
                                                title="Delete task"
                                                className="shrink-0 p-1 text-text-muted hover:text-accent-soft-coral transition-colors duration-[120ms]"
                                              >
                                                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                                  <line x1="18" y1="6" x2="6" y2="18" />
                                                  <line x1="6" y1="6" x2="18" y2="18" />
                                                </svg>
                                              </button>
                                            </>
                                          )}
                                        </motion.div>
                                      </motion.li>
                                    ))}
                                  </AnimatePresence>
                                </ul>
                              )}
                              {taskError && (
                                <p className="mt-2 text-small text-accent-soft-coral" role="alert">{taskError}</p>
                              )}
                              <AnimatePresence initial={false} mode="wait">
                                {topic.tasks.length === 0 || composerOpen ? (
                                  <Collapse key="composer">
                                    <form
                                      onSubmit={(e) => { e.preventDefault(); handleAddTask(topic.id); }}
                                      className="pt-3 flex flex-col sm:flex-row gap-3 sm:items-center"
                                    >
                                      <Input
                                        autoFocus
                                        value={newTaskText}
                                        onChange={(e) => setNewTaskText(e.target.value)}
                                        placeholder="New task…"
                                        aria-label="New task"
                                        className="flex-1"
                                      />
                                      <Input
                                        type="number"
                                        min="1"
                                        value={newTaskMinutes}
                                        onChange={(e) => setNewTaskMinutes(e.target.value)}
                                        placeholder="30"
                                        aria-label="Estimated minutes"
                                        className="w-full sm:w-24"
                                      />
                                      <Button type="submit" variant="default" size="md" className="w-full sm:w-auto">
                                        Add task
                                      </Button>
                                    </form>
                                  </Collapse>
                                ) : (
                                  <button
                                    key="add"
                                    type="button"
                                    aria-expanded={composerOpen}
                                    onClick={() => { setTaskComposerFor(topic.id); setNewTaskText(''); setNewTaskMinutes('30'); setTaskError(null); }}
                                    className="mt-3 flex items-center gap-2 text-small text-text-secondary hover:text-text-primary transition-colors duration-[120ms]"
                                  >
                                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                      <line x1="12" y1="5" x2="12" y2="19" />
                                      <line x1="5" y1="12" x2="19" y2="12" />
                                    </svg>
                                    Add task
                                  </button>
                                )}
                              </AnimatePresence>
                            </div>
                          </Collapse>
                        )}
                      </AnimatePresence>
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

      {/* Delete Course Confirm */}
      {deleteCourseConfirm && (
        <ConfirmDialog
          isOpen
          title="Delete Course"
          message={`Delete "${course.name}"? This cannot be undone.`}
          confirmText="Delete"
          onConfirm={() => { deleteCourse(course.id); navigate('/dashboard'); }}
          onCancel={() => setDeleteCourseConfirm(false)}
          variant="danger"
        />
      )}

      {/* Delete Topic Confirm */}
      {deleteTopicConfirm && (
        <ConfirmDialog
          isOpen
          title="Delete Topic"
          message="Delete this topic? This cannot be undone."
          confirmText="Delete"
          onConfirm={() => { deleteTopic(course.id, deleteTopicConfirm!); setDeleteTopicConfirm(null); }}
          onCancel={() => setDeleteTopicConfirm(null)}
          variant="danger"
        />
      )}
    </main>
  );
}
