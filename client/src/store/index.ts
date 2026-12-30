import { create } from 'zustand';
import type { AppData, Course, Topic, MustKnowItem, TopicTask, OptionalTask, ISODate, ISOTimestamp } from '@shared/types';
import { createEmptyAppData } from '../lib/storage';
import { ApiError, enqueueWrite, request } from '../lib/api';
import { v4 as uuidv4 } from 'uuid';

interface AppStore extends AppData {
  /** True after the first GET /state succeeded. */
  loaded: boolean;
  /** Last failed server write; the sync banner offers a reload. */
  apiError: string | null;

  /** Loads the snapshot from the server. */
  load: () => Promise<void>;

  // Settings
  setDailyGoalHours: (hours: number) => void;
  setOverallDeadline: (date: ISODate | null) => void;
  setStudyMultiplier: (multiplier: number) => void;

  // Courses
  addCourse: (course: Omit<Course, 'id' | 'order'>) => string;
  updateCourse: (id: string, updates: Partial<Course>) => void;
  deleteCourse: (id: string) => void;
  reorderCourses: (courseIds: string[]) => void;

  // Topics
  addTopic: (courseId: string, topic: Omit<Topic, 'id'>) => string;
  deleteTopic: (courseId: string, topicId: string) => void;
  completeTopic: (courseId: string, topicId: string, completedAt?: ISOTimestamp) => void;
  uncompleteTopic: (courseId: string, topicId: string) => void;
  setTopicNotToday: (courseId: string, topicId: string, date: ISODate | null) => void;

  // Must-know items
  addMustKnow: (courseId: string, topicId: string, item: Omit<MustKnowItem, 'id'>) => string;
  updateMustKnow: (courseId: string, topicId: string, itemId: string, updates: Partial<MustKnowItem>) => void;
  deleteMustKnow: (courseId: string, topicId: string, itemId: string) => void;
  toggleMustKnowReview: (courseId: string, topicId: string, itemId: string) => void;

  // Topic tasks
  addTopicTask: (courseId: string, topicId: string, task: Omit<TopicTask, 'id'>) => string;
  updateTopicTask: (courseId: string, topicId: string, taskId: string, updates: Partial<TopicTask>) => void;
  deleteTopicTask: (courseId: string, topicId: string, taskId: string) => void;
  completeTopicTask: (courseId: string, topicId: string, taskId: string, completedAt?: ISOTimestamp) => void;
  uncompleteTopicTask: (courseId: string, topicId: string, taskId: string) => void;

  // Optional tasks
  addOptionalTask: (task: Omit<OptionalTask, 'id'>) => string;
  updateOptionalTask: (id: string, updates: Partial<OptionalTask>) => void;
  deleteOptionalTask: (id: string) => void;
  toggleOptionalTask: (id: string) => void;

  // AI generation (server queue; client polls course status while busy)
  generateTopic: (courseId: string, topicId: string) => void;
  generatePendingTopics: (courseId: string) => void;
  retryFailedTopics: (courseId: string) => void;
  syncCourseTopics: (courseId: string, topics: Topic[]) => void;

  // Utility
  setAllData: (data: AppData) => void;
  reset: () => void;
}

const initialState = createEmptyAppData();

function reportError(message: string) {
  useAppStore.setState({ apiError: message });
}

function write(run: () => Promise<unknown>) {
  enqueueWrite(run, reportError);
}

const POLL_INTERVAL_MS = 1000;
const pollingCourses = new Set<string>();

function startPolling(courseId: string): void {
  if (pollingCourses.has(courseId)) return;
  pollingCourses.add(courseId);
  let failures = 0;

  const tick = async (): Promise<void> => {
    if (!pollingCourses.has(courseId)) return;
    try {
      const res = await request<{ busy: boolean; topics: Topic[] }>(`/courses/${courseId}/ai-status`);
      failures = 0;
      useAppStore.getState().syncCourseTopics(courseId, res.topics);
      if (!pollingCourses.has(courseId)) return;
      if (res.busy || res.topics.some((topic) => topic.ai.status === 'loading')) {
        setTimeout(() => void tick(), POLL_INTERVAL_MS);
      } else {
        pollingCourses.delete(courseId);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        pollingCourses.delete(courseId);
        return;
      }
      failures++;
      if (pollingCourses.has(courseId) && failures < 5) {
        setTimeout(() => void tick(), POLL_INTERVAL_MS);
      } else {
        pollingCourses.delete(courseId);
        reportError('Lost contact with the server while generating AI content.');
      }
    }
  };
  void tick();
}

function setTopicAi(courseId: string, topicIds: string[], ai: Topic['ai']): void {
  useAppStore.setState((state) => ({
    courses: state.courses.map((course) =>
      course.id === courseId
        ? {
            ...course,
            topics: course.topics.map((topic) =>
              topicIds.includes(topic.id) ? { ...topic, ai } : topic
            ),
          }
        : course
    ),
  }));
}

export const useAppStore = create<AppStore>()((set, get) => ({
  ...initialState,
  loaded: false,
  apiError: null,

  load: async () => {
    const data = await request<AppData>('/state');
    set({ ...data, loaded: true, apiError: null });
    for (const course of data.courses) {
      if (course.topics.some((topic) => topic.ai.status === 'loading')) startPolling(course.id);
    }
  },

  // Settings
  setDailyGoalHours: (hours: number) => {
    set((state) => ({ settings: { ...state.settings, dailyGoalHours: hours } }));
    write(() => request('/settings', { method: 'PUT', body: { dailyGoalHours: hours } }));
  },

  setOverallDeadline: (date: ISODate | null) => {
    set((state) => ({ settings: { ...state.settings, overallDeadline: date } }));
    write(() => request('/settings', { method: 'PUT', body: { overallDeadline: date } }));
  },

  setStudyMultiplier: (multiplier: number) => {
    set((state) => ({ settings: { ...state.settings, studyMultiplier: multiplier } }));
    write(() => request('/settings', { method: 'PUT', body: { studyMultiplier: multiplier } }));
  },

  // Courses
  addCourse: (courseData) => {
    const id = uuidv4();
    const newCourse: Course = {
      ...courseData,
      id,
      order: get().courses.length,
    };
    set((state) => ({ courses: [...state.courses, newCourse] }));
    write(() => request('/courses', { method: 'POST', body: newCourse }));
    return id;
  },

  updateCourse: (id: string, updates: Partial<Course>) => {
    const patch: Partial<Course> = {
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.playlistId !== undefined ? { playlistId: updates.playlistId } : {}),
      ...(updates.playlistUrl !== undefined ? { playlistUrl: updates.playlistUrl } : {}),
      ...(updates.startDate !== undefined ? { startDate: updates.startDate } : {}),
      ...(updates.deadline !== undefined ? { deadline: updates.deadline } : {}),
    };
    set((state) => ({
      courses: state.courses.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
    if (Object.keys(patch).length > 0) {
      write(() => request(`/courses/${id}`, { method: 'PATCH', body: patch }));
    }
  },

  deleteCourse: (id: string) => {
    const remaining = get()
      .courses.filter((c) => c.id !== id)
      .sort((a, b) => a.order - b.order)
      .map((c, index) => ({ ...c, order: index }));
    set({ courses: remaining });
    const ids = remaining.map((c) => c.id);
    write(async () => {
      await request(`/courses/${id}`, { method: 'DELETE' });
      await request('/courses/reorder', { method: 'POST', body: { ids } });
    });
  },

  reorderCourses: (courseIds: string[]) => {
    set((state) => ({
      courses: courseIds
        .map((id, index) => {
          const course = state.courses.find((c) => c.id === id);
          return course ? { ...course, order: index } : null;
        })
        .filter((c): c is Course => c !== null),
    }));
    write(() => request('/courses/reorder', { method: 'POST', body: { ids: courseIds } }));
  },

  // Topics
  addTopic: (courseId: string, topicData) => {
    const id = uuidv4();
    const newTopic: Topic = { ...topicData, id };
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId ? { ...c, topics: [...c.topics, newTopic] } : c
      ),
    }));
    write(() => request(`/courses/${courseId}/topics`, { method: 'POST', body: newTopic }));
    return id;
  },

  deleteTopic: (courseId: string, topicId: string) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? { ...c, topics: c.topics.filter((t) => t.id !== topicId) }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}`, { method: 'DELETE' }));
  },

  completeTopic: (courseId: string, topicId: string, completedAt?: ISOTimestamp) => {
    const ts = completedAt ?? new Date().toISOString();
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) => (t.id === topicId ? { ...t, completedAt: ts } : t)),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/complete`, { method: 'POST', body: { completedAt: ts } }));
  },

  uncompleteTopic: (courseId: string, topicId: string) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) => (t.id === topicId ? { ...t, completedAt: null } : t)),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/uncomplete`, { method: 'POST', body: {} }));
  },

  setTopicNotToday: (courseId: string, topicId: string, date: ISODate | null) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) => (t.id === topicId ? { ...t, notTodayDate: date } : t)),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/not-today`, { method: 'POST', body: { date } }));
  },

  // Must-know items
  addMustKnow: (courseId: string, topicId: string, itemData) => {
    const id = uuidv4();
    const newItem: MustKnowItem = { ...itemData, id };
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId ? { ...t, mustKnow: [...t.mustKnow, newItem] } : t
              ),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/must-know`, { method: 'POST', body: newItem }));
    return id;
  },

  updateMustKnow: (courseId: string, topicId: string, itemId: string, updates: Partial<MustKnowItem>) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId
                  ? {
                      ...t,
                      mustKnow: t.mustKnow.map((i) => (i.id === itemId ? { ...i, ...updates } : i)),
                    }
                  : t
              ),
            }
          : c
      ),
    }));
    write(() =>
      request(`/topics/${topicId}/must-know/${itemId}`, { method: 'PATCH', body: updates })
    );
  },

  deleteMustKnow: (courseId: string, topicId: string, itemId: string) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId
                  ? { ...t, mustKnow: t.mustKnow.filter((i) => i.id !== itemId) }
                  : t
              ),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/must-know/${itemId}`, { method: 'DELETE' }));
  },

  toggleMustKnowReview: (courseId: string, topicId: string, itemId: string) => {
    const topic = get().courses.find((c) => c.id === courseId)?.topics.find((t) => t.id === topicId);
    const item = topic?.mustKnow.find((i) => i.id === itemId);
    if (!item) return;
    const needsReview = !item.needsReview;
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId
                  ? {
                      ...t,
                      mustKnow: t.mustKnow.map((i) => (i.id === itemId ? { ...i, needsReview } : i)),
                    }
                  : t
              ),
            }
          : c
      ),
    }));
    write(() =>
      request(`/topics/${topicId}/must-know/${itemId}/review`, {
        method: 'POST',
        body: { needsReview },
      })
    );
  },

  // Topic tasks
  addTopicTask: (courseId: string, topicId: string, taskData) => {
    const id = uuidv4();
    const newTask: TopicTask = { ...taskData, id };
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId ? { ...t, tasks: [...t.tasks, newTask] } : t
              ),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/tasks`, { method: 'POST', body: newTask }));
    return id;
  },

  updateTopicTask: (courseId: string, topicId: string, taskId: string, updates: Partial<TopicTask>) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId
                  ? {
                      ...t,
                      tasks: t.tasks.map((tk) => (tk.id === taskId ? { ...tk, ...updates } : tk)),
                    }
                  : t
              ),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/tasks/${taskId}`, { method: 'PATCH', body: updates }));
  },

  deleteTopicTask: (courseId: string, topicId: string, taskId: string) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId ? { ...t, tasks: t.tasks.filter((tk) => tk.id !== taskId) } : t
              ),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/tasks/${taskId}`, { method: 'DELETE' }));
  },

  completeTopicTask: (courseId: string, topicId: string, taskId: string, completedAt?: ISOTimestamp) => {
    const ts = completedAt ?? new Date().toISOString();
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId
                  ? {
                      ...t,
                      tasks: t.tasks.map((tk) => (tk.id === taskId ? { ...tk, completedAt: ts } : tk)),
                    }
                  : t
              ),
            }
          : c
      ),
    }));
    write(() =>
      request(`/topics/${topicId}/tasks/${taskId}/complete`, {
        method: 'POST',
        body: { completedAt: ts },
      })
    );
  },

  uncompleteTopicTask: (courseId: string, topicId: string, taskId: string) => {
    set((state) => ({
      courses: state.courses.map((c) =>
        c.id === courseId
          ? {
              ...c,
              topics: c.topics.map((t) =>
                t.id === topicId
                  ? {
                      ...t,
                      tasks: t.tasks.map((tk) => (tk.id === taskId ? { ...tk, completedAt: null } : tk)),
                    }
                  : t
              ),
            }
          : c
      ),
    }));
    write(() => request(`/topics/${topicId}/tasks/${taskId}/uncomplete`, { method: 'POST', body: {} }));
  },

  // Optional tasks
  addOptionalTask: (taskData) => {
    const id = uuidv4();
    const newTask: OptionalTask = { ...taskData, id };
    set((state) => ({ optionalTasks: [...state.optionalTasks, newTask] }));
    write(() => request('/optional-tasks', { method: 'POST', body: newTask }));
    return id;
  },

  updateOptionalTask: (id: string, updates: Partial<OptionalTask>) => {
    set((state) => ({
      optionalTasks: state.optionalTasks.map((t) => (t.id === id ? { ...t, ...updates } : t)),
    }));
    write(() => request(`/optional-tasks/${id}`, { method: 'PATCH', body: updates }));
  },

  deleteOptionalTask: (id: string) => {
    set((state) => ({ optionalTasks: state.optionalTasks.filter((t) => t.id !== id) }));
    write(() => request(`/optional-tasks/${id}`, { method: 'DELETE' }));
  },

  toggleOptionalTask: (id: string) => {
    const task = get().optionalTasks.find((t) => t.id === id);
    if (!task) return;
    const done = !task.done;
    set((state) => ({
      optionalTasks: state.optionalTasks.map((t) => (t.id === id ? { ...t, done } : t)),
    }));
    write(() => request(`/optional-tasks/${id}`, { method: 'PATCH', body: { done } }));
  },

  // AI generation
  generateTopic: (courseId, topicId) => {
    setTopicAi(courseId, [topicId], { status: 'loading' });
    void request(`/topics/${topicId}/generate`, { method: 'POST', body: {} })
      .then(() => startPolling(courseId))
      .catch((err) => {
        setTopicAi(courseId, [topicId], {
          status: 'failed',
          error: err instanceof Error ? err.message : 'Could not start AI generation',
        });
      });
  },

  generatePendingTopics: (courseId) => {
    const course = get().courses.find((c) => c.id === courseId);
    const ids = course?.topics.filter((t) => t.ai.status === 'pending').map((t) => t.id) ?? [];
    if (ids.length === 0) return;
    setTopicAi(courseId, ids, { status: 'loading' });
    void request(`/courses/${courseId}/generate-pending`, { method: 'POST', body: {} })
      .then(() => startPolling(courseId))
      .catch((err) => {
        setTopicAi(courseId, ids, {
          status: 'failed',
          error: err instanceof Error ? err.message : 'Could not start AI generation',
        });
      });
  },

  retryFailedTopics: (courseId) => {
    const course = get().courses.find((c) => c.id === courseId);
    const ids = course?.topics.filter((t) => t.ai.status === 'failed').map((t) => t.id) ?? [];
    if (ids.length === 0) return;
    setTopicAi(courseId, ids, { status: 'loading' });
    void request(`/courses/${courseId}/retry-failed`, { method: 'POST', body: {} })
      .then(() => startPolling(courseId))
      .catch((err) => {
        setTopicAi(courseId, ids, {
          status: 'failed',
          error: err instanceof Error ? err.message : 'Could not start AI generation',
        });
      });
  },

  syncCourseTopics: (courseId, serverTopics) => {
    set((state) => ({
      courses: state.courses.map((course) => {
        if (course.id !== courseId) return course;
        const byId = new Map(serverTopics.map((topic) => [topic.id, topic]));
        return {
          ...course,
          topics: course.topics.map((topic) => {
            const server = byId.get(topic.id);
            if (!server) return topic;
            if (
              server.title === topic.title &&
              server.ai.status === topic.ai.status &&
              server.ai.error === topic.ai.error &&
              JSON.stringify(server.mustKnow) === JSON.stringify(topic.mustKnow)
            ) {
              return topic;
            }
            return { ...topic, title: server.title, mustKnow: server.mustKnow, ai: server.ai };
          }),
        };
      }),
    }));
  },

  // Utility
  setAllData: (data: AppData) => {
    set(data);
    write(() => request('/backup/import', { method: 'POST', body: data }));
  },

  reset: () => {
    const empty = createEmptyAppData();
    set(empty);
    write(() => request('/backup/import', { method: 'POST', body: empty }));
  },
}));
